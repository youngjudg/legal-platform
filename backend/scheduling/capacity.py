"""Transactional capacity commands shared with the existing reservation API."""
import hashlib
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils.timezone import now as server_now
from psycopg.types.range import Range

from identity.models import User
from qualification.models import Application
from qualification.policy import service_eligible

from .models import Reservation, WorkWindow, occupied_range
from .start_policy import start_grace

LIVE = (Reservation.State.HELD, Reservation.State.CONFIRMED)


class CapacityError(Exception):
    def __init__(self, code, status=409):
        self.code = code
        self.status = status


def constraint(error):
    return getattr(getattr(error.__cause__, "diag", None), "constraint_name", None)


def lock_lawyer(identifier):
    # Serialize capacity changes without blocking the foreign-key reference
    # written by a concurrent qualification audit for this lawyer.
    lawyer = User.objects.select_for_update(no_key=True).filter(pk=identifier, role=User.Role.LAWYER).first()
    if lawyer is None:
        raise CapacityError("not_found", 404)
    return lawyer


def check_qualification(lawyer):
    qualification = Application.objects.select_for_update().filter(user=lawyer).first()
    if not lawyer.is_active or qualification is None or not service_eligible(qualification):
        raise CapacityError("lawyer_unavailable")


def expire(lawyer, now):
    Reservation.objects.filter(
        lawyer=lawyer, state=Reservation.State.HELD, expires_at__lte=now,
    ).update(state=Reservation.State.EXPIRED)


def existing_claim(customer, key, fingerprint):
    item = Reservation.objects.filter(customer=customer, request_key=key).first()
    if item is not None and item.request_fingerprint != fingerprint:
        raise CapacityError("idempotency_conflict")
    return item


def claim(customer, lawyer_id, start=None, end=None, *, mode=None, duration=None, key=None, channel=None):
    canonical = (lawyer_id, mode, start, end, duration)
    if channel is not None:
        canonical += (channel,)
    fingerprint = hashlib.sha256(repr(canonical).encode()).hexdigest() if key else ""
    try:
        with transaction.atomic():
            lawyer = lock_lawyer(lawyer_id)
            check_time = server_now()
            expire(lawyer, check_time)
            if key:
                replay = existing_claim(customer, key, fingerprint)
                if replay is not None:
                    return replay, False

            check_qualification(lawyer)
            now = server_now()
            expire(lawyer, now)
            if mode == "immediate":
                start = now
                end = now + duration
            if start < now or end <= start:
                raise CapacityError("invalid_interval", 400)
            slot = Range(start, end, "[)")
            windows = WorkWindow.objects.filter(lawyer=lawyer)
            # Preserve the original prototype contract for lawyers without a configured schedule.
            # When a schedule exists, this legacy scheduled path uses the same admission rule.
            if (mode or windows.exists()) and not windows.filter(
                active=True, mode=mode or "scheduled", slot__contains=slot
            ).exists():
                raise CapacityError("capacity_unavailable")

            expires_at = None
            if mode:
                ttl = getattr(settings, "B14_HOLD_TTL", None)
                if not isinstance(ttl, timedelta) or ttl <= timedelta():
                    raise CapacityError("hold_policy_unconfigured", 503)
                expires_at = min(now + ttl, end if mode == "immediate" else start)
                if expires_at <= now:
                    raise CapacityError("invalid_interval", 400)

            booking_mode = mode or Reservation.Mode.SCHEDULED
            grace = start_grace(booking_mode)
            if grace is None:
                raise CapacityError("start_policy_unconfigured", 503)
            try:
                start_before = start + grace
            except OverflowError as error:
                raise CapacityError("invalid_interval", 400) from error
            if channel:
                from consultations.policy import SESSION_DURATION

                if end - start != SESSION_DURATION:
                    raise CapacityError("invalid_interval", 400)
            item = Reservation.objects.create(
                customer=customer, lawyer=lawyer, slot=slot, expires_at=expires_at,
                mode=booking_mode, start_before=start_before,
                state=Reservation.State.HELD if mode else Reservation.State.CONFIRMED,
                request_key=key, request_fingerprint=fingerprint,
            )
            if channel:
                from payments.pricing import freeze_quote

                freeze_quote(item, channel)
            from communications.service import publish

            publish(item, f"reservation:{item.pk}", "consultation_requested", customer.pk)
            if item.state == Reservation.State.CONFIRMED:
                publish(item, f"confirmed:{item.pk}", "reservation_confirmed")
    except IntegrityError as error:
        if constraint(error) == "no_overlapping_lawyer_capacity":
            raise CapacityError("capacity_conflict") from error
        if key and constraint(error) == "unique_capacity_request":
            return existing_claim(customer, key, fingerprint), False
        raise
    return item, True


def lock_owned_claim(customer, identifier):
    current = Reservation.objects.filter(customer=customer, pk=identifier, request_key__isnull=False).first()
    if current is None:
        raise CapacityError("not_found", 404)
    lawyer = lock_lawyer(current.lawyer_id)
    current.refresh_from_db()
    return lawyer, current


def recover(customer, identifier):
    current = Reservation.objects.filter(customer=customer, pk=identifier, request_key__isnull=False).first()
    if current is None:
        raise CapacityError("not_found", 404)
    if current.state == Reservation.State.HELD and current.expires_at <= server_now():
        current.state = Reservation.State.EXPIRED
    return current


@transaction.atomic
def confirm(customer, identifier):
    lawyer, current = lock_owned_claim(customer, identifier)
    if current.mode == Reservation.Mode.UNKNOWN:
        raise CapacityError("booking_mode_unknown")
    if current.state == Reservation.State.CONFIRMED:
        return current
    now = server_now()
    expire(lawyer, now)
    current.refresh_from_db()
    # Return the expired state so the transaction commits the expiry transition.
    if current.state == Reservation.State.EXPIRED:
        return current
    check_qualification(lawyer)
    if current.expires_at <= server_now():
        current.state = Reservation.State.EXPIRED
        current.save(update_fields=["state"])
        return current
    current.state = Reservation.State.CONFIRMED
    current.expires_at = None
    current.save(update_fields=["state", "expires_at"])
    from communications.service import publish

    publish(current, f"confirmed:{current.pk}", "reservation_confirmed")
    return current


@transaction.atomic
def add_window(owner, mode, start, end):
    lawyer = lock_lawyer(owner.pk)
    if start < server_now() or end <= start:
        raise CapacityError("invalid_interval", 400)
    try:
        with transaction.atomic():
            return WorkWindow.objects.create(lawyer=lawyer, mode=mode, slot=Range(start, end, "[)"))
    except IntegrityError as error:
        if constraint(error) == "no_overlapping_work_windows":
            raise CapacityError("capacity_conflict") from error
        raise


@transaction.atomic
def remove_window(owner, identifier):
    lawyer = lock_lawyer(owner.pk)
    item = WorkWindow.objects.filter(lawyer=lawyer, pk=identifier, active=True).first()
    if not item:
        raise CapacityError("not_found", 404)
    now = server_now()
    expire(lawyer, now)
    if Reservation.objects.alias(occupied=occupied_range()).filter(
        lawyer=lawyer, state__in=LIVE, occupied__overlap=item.slot
    ).exists() and item.slot.upper > now:
        raise CapacityError("capacity_in_use")
    item.active = False
    item.save(update_fields=["active"])
