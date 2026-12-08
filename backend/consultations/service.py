from datetime import timedelta

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils.timezone import now as server_now
from psycopg.types.range import Range

from identity.models import User
from scheduling.capacity import CapacityError, LIVE, check_qualification, constraint, expire, lock_lawyer
from scheduling.models import Reservation, WorkWindow, occupied_range
from scheduling.start_policy import start_grace

from .models import Extension, ExtensionFailure, Session, SessionEvent
from .policy import SESSION_DURATION, extension_policy


def verified_initial_payment(reservation):
    from django.conf import settings

    from payments.service import settled

    return getattr(settings, "SIMULATED_PAYMENTS_ENABLED", False) is True and settled(reservation)


def owned_reservation(actor, identifier):
    scope = {
        User.Role.CUSTOMER: Q(customer=actor),
        User.Role.LAWYER: Q(lawyer=actor),
    }.get(actor.role)
    if scope is None:
        raise CapacityError("forbidden", 403)
    reservation = Reservation.objects.filter(
        scope, pk=identifier, state=Reservation.State.CONFIRMED, consultation_extension__isnull=True,
        superseded_consultation_hold__isnull=True,
    ).first()
    if reservation is None:
        raise CapacityError("not_found", 404)
    return reservation


def lock_context(actor, identifier):
    reservation = owned_reservation(actor, identifier)
    lawyer = lock_lawyer(reservation.lawyer_id)
    reservation.refresh_from_db()
    if reservation.mode == Reservation.Mode.UNKNOWN:
        raise CapacityError("booking_mode_unknown")
    session, _ = Session.objects.get_or_create(
        reservation=reservation, defaults={"scheduled_at": reservation.slot.lower},
    )
    return reservation, session, lawyer


def event(session, actor, code, now):
    entry = SessionEvent.objects.create(session=session, actor=actor, code=code, at=now)
    from communications.service import SESSION_EVENTS, publish

    if code in SESSION_EVENTS:
        publish(session.reservation, f"session:{entry.pk}", code, actor.pk if actor else None)


def require_available(reservation, slot, now, *, replacing_booking=False, replacing_hold=None):
    expire(reservation.lawyer_id, now)
    if not WorkWindow.objects.filter(
        lawyer_id=reservation.lawyer_id, mode=reservation.mode, active=True, slot__contains=slot,
    ).exists():
        raise CapacityError("capacity_unavailable")
    occupied = Reservation.objects.alias(occupied=occupied_range()).filter(
        lawyer_id=reservation.lawyer_id, state__in=LIVE, occupied__overlap=slot,
    )
    if replacing_booking:
        occupied = occupied.exclude(pk=reservation.pk)
    if replacing_hold is not None:
        occupied = occupied.exclude(pk=replacing_hold)
    if occupied.exists():
        raise CapacityError("capacity_conflict")


def ended_at(session, now):
    if session.ended_at is not None:
        return session.ended_at
    if session.deadline is not None and session.deadline <= now:
        return session.deadline
    return None


def first_session_end(session, current_end):
    first_end = session.events.filter(code__in=["session_ended", "session_expired"]).order_by(
        "at",
    ).values_list("at", flat=True).first()
    return first_end if first_end is not None else current_end


def record_expiry(session, now):
    expiry = ended_at(session, now)
    if expiry and session.ended_at is None:
        session.ended_at = expiry
        session.save(update_fields=["ended_at"])
        event(session, None, "session_expired", expiry)


@transaction.atomic
def ready(actor, identifier):
    reservation, session, lawyer = lock_context(actor, identifier)
    if reservation.mode != Reservation.Mode.SCHEDULED:
        raise CapacityError("scheduled_required")
    if session.lawyer_ready_at is None:
        check_qualification(lawyer)
        now = server_now()
        enforce_start_window(reservation, now)
        session.lawyer_ready_at = now
        session.save(update_fields=["lawyer_ready_at"])
        event(session, actor, "lawyer_ready", now)
    return session


def enforce_start_window(reservation, now):
    if start_grace(reservation.mode) is None:
        raise CapacityError("start_policy_unconfigured", 503)
    if reservation.start_before is None or now >= reservation.start_before:
        raise CapacityError("reservation_expired")


@transaction.atomic
def start(actor, identifier):
    reservation, session, lawyer = lock_context(actor, identifier)
    if session.started_at is not None:
        return session
    check_qualification(lawyer)
    now = server_now()
    enforce_start_window(reservation, now)
    if now < session.scheduled_at:
        raise CapacityError("session_too_early")
    if reservation.mode == Reservation.Mode.SCHEDULED and session.lawyer_ready_at is None:
        raise CapacityError("lawyer_not_ready")
    if not verified_initial_payment(reservation):
        raise CapacityError("payment_required")
    deadline = now + SESSION_DURATION
    slot = Range(now, deadline, "[)")
    require_available(reservation, slot, now, replacing_booking=True)
    try:
        with transaction.atomic():
            reservation.operational_slot = slot
            reservation.save(update_fields=["operational_slot"])
    except IntegrityError as error:
        if constraint(error) == "no_overlapping_lawyer_capacity":
            raise CapacityError("capacity_conflict") from error
        raise
    session.started_at, session.deadline = now, deadline
    session.save(update_fields=["started_at", "deadline"])
    event(session, actor, "session_started", now)
    return session


@transaction.atomic
def end(actor, identifier):
    reservation, session, _ = lock_context(actor, identifier)
    if session.started_at is None:
        raise CapacityError("session_not_started")
    now = server_now()
    record_expiry(session, now)
    if session.ended_at is None:
        # A clock correction cannot move the end before the recorded start.
        allocation = session.active_capacity or reservation
        lower = allocation.operational_slot.lower
        if now < lower and session.active_capacity_id is not None:
            raise CapacityError("session_too_early")
        stop = max(now, lower)
        allocation.operational_slot = Range(lower, stop, "[)")
        allocation.save(update_fields=["operational_slot"])
        session.ended_at = stop
        session.save(update_fields=["ended_at"])
        event(session, actor, "session_ended", stop)
    release_interrupted_hold(session, now)
    return session


def interrupted_extension(extension, session, now):
    stop = ended_at(session, now)
    return (
        extension.state == Extension.State.APPROVED and extension.approved_restart_at is None
        and stop is not None and extension.payment_deadline is not None and stop <= extension.payment_deadline
    )


def effective_extension_state(extension, session, now):
    if interrupted_extension(extension, session, now):
        return Extension.State.REAPPROVAL
    if extension.state in (Extension.State.WAITING, Extension.State.REVIEW) and extension.response_deadline is None:
        return Extension.State.EXPIRED
    stop = {
        Extension.State.WAITING: extension.response_deadline,
        Extension.State.REVIEW: extension.response_deadline,
        Extension.State.APPROVED: extension.payment_deadline,
    }.get(extension.state)
    return Extension.State.EXPIRED if stop and now >= stop else extension.state


def extension_reason(extension, session, now):
    current = effective_extension_state(extension, session, now)
    if current == Extension.State.REJECTED:
        return "lawyer_rejected"
    if current == Extension.State.REAPPROVAL:
        return "session_ended_before_payment"
    if current != Extension.State.EXPIRED:
        return extension.capacity_issue or None
    if extension.state == Extension.State.APPROVED:
        return "payment_timeout" if extension.payment_deadline else "legacy_deadline_unknown"
    if extension.state in (Extension.State.WAITING, Extension.State.REVIEW) and extension.response_deadline:
        return "lawyer_response_timeout"
    return "legacy_deadline_unknown"


def record_extension_failure(extension, operation, code, at):
    ExtensionFailure.objects.create(extension=extension, operation=operation, code=code, at=at)


def release_interrupted_hold(session, now):
    if ended_at(session, now) is None:
        return
    interrupted = session.extensions.filter(
        state=Extension.State.APPROVED, approved_restart_at__isnull=True,
    ).first()
    if interrupted is None or not interrupted_extension(interrupted, session, now):
        return
    Reservation.objects.filter(pk=interrupted.capacity_hold_id, state=Reservation.State.HELD).update(
        state=Reservation.State.EXPIRED,
    )
    record_extension_failure(interrupted, "lifecycle", "session_ended_before_payment", ended_at(session, now))
    interrupted.state = Extension.State.REAPPROVAL
    interrupted.save(update_fields=["state"])
    event(session, None, "extension_hold_released", now)


def check_extension_capacity(reservation, session, minutes, now):
    start = max(ended_at(session, now) or session.deadline, now)
    slot = Range(start, start + timedelta(minutes=minutes), "[)")
    require_available(reservation, slot, now)
    return slot


@transaction.atomic
def request_extension(actor, identifier, key, minutes):
    reservation, session, lawyer = lock_context(actor, identifier)
    existing = session.extensions.filter(request_key=key).first()
    if existing is not None:
        if existing.minutes != minutes:
            raise CapacityError("idempotency_conflict")
        return session, existing, False
    check_qualification(lawyer)
    now = server_now()
    record_expiry(session, now)
    policy = extension_policy()
    if not session.started_at:
        raise CapacityError("extension_closed")
    if session.ended_at and now - session.ended_at >= policy["after_end"]:
        raise CapacityError("extension_closed")
    if session.active_capacity_id and not session.ended_at and now < session.active_capacity.operational_slot.lower:
        raise CapacityError("session_too_early")
    if not session.ended_at and session.deadline - now > policy["before_end"]:
        raise CapacityError("extension_too_early")
    release_interrupted_hold(session, now)
    prior = session.extensions.order_by("-created_at", "-pk").first()
    replaces = None
    if prior and prior.state != Extension.State.APPLIED:
        if prior.replaces_id or prior.capacity_issue or extension_reason(prior, session, now) != "lawyer_response_timeout":
            raise CapacityError("extension_pending")
        replaces = prior
    if session.ended_at is None:
        check_extension_capacity(reservation, session, minutes, now)
    else:
        expire(lawyer.pk, now)
    if replaces:
        from communications.expiry import publish_expiry

        publish_expiry(session, replaces, "extension_response_expired", replaces.response_deadline)
        event(session, None, "extension_expired", replaces.response_deadline)
        ExtensionFailure.objects.get_or_create(
            extension=replaces, operation="lifecycle", code="lawyer_response_timeout",
            at=replaces.response_deadline,
        )
    extension = session.extensions.create(
        request_key=key, minutes=minutes, state=Extension.State.WAITING,
        response_deadline=now + policy["lawyer_response"], replaces=replaces,
    )
    event(session, actor, "extension_replaced" if replaces else "extension_requested", now)
    return session, extension, True


@transaction.atomic
def review_extension(actor, identifier, extension_id, action, restart_at=None, *, report_capacity=False):
    reservation, session, lawyer = lock_context(actor, identifier)
    extension = session.extensions.filter(pk=extension_id).first()
    if extension is None:
        raise CapacityError("not_found", 404)
    check_qualification(lawyer)
    now = server_now()
    record_expiry(session, now)
    policy = extension_policy()
    release_interrupted_hold(session, now)
    extension.refresh_from_db()
    current = effective_extension_state(extension, session, now)
    if current == Extension.State.EXPIRED:
        raise CapacityError("extension_expired")

    if action == "available" and current == Extension.State.WAITING:
        extension.state = Extension.State.REVIEW
    elif action == "approve" and current in (Extension.State.REVIEW, Extension.State.REAPPROVAL):
        if current == Extension.State.REAPPROVAL:
            if extension.previous_hold_id or not extension.capacity_hold_id:
                raise CapacityError("extension_state_conflict")
            extension.previous_hold = extension.capacity_hold
        if session.ended_at is not None:
            if restart_at is None or restart_at <= now:
                raise CapacityError("future_restart_required")
            if restart_at - first_session_end(session, session.ended_at) > policy["max_restart"]:
                raise CapacityError("restart_too_late")
            try:
                slot = Range(restart_at, restart_at + timedelta(minutes=extension.minutes), "[)")
            except OverflowError:
                raise CapacityError("invalid_interval", 400)
            extension.approved_restart_at = restart_at
        else:
            if restart_at is not None:
                raise CapacityError("restart_not_applicable")
            slot = Range(session.deadline, session.deadline + timedelta(minutes=extension.minutes), "[)")
        extension.payment_deadline = min(now + policy["payment"], slot.lower)
        try:
            with transaction.atomic():
                require_available(reservation, slot, now)
                extension.capacity_hold = Reservation.objects.create(
                    customer=reservation.customer, lawyer=lawyer, mode=reservation.mode,
                    slot=slot, state=Reservation.State.HELD, expires_at=extension.payment_deadline,
                )
        except (CapacityError, IntegrityError) as error:
            code = error.code if isinstance(error, CapacityError) else (
                "capacity_conflict" if constraint(error) == "no_overlapping_lawyer_capacity" else None
            )
            if code not in ("capacity_conflict", "capacity_unavailable"):
                raise
            if not report_capacity:
                raise CapacityError(code) from error
            extension.refresh_from_db()
            extension.capacity_issue = code
            extension.save(update_fields=["capacity_issue"])
            record_extension_failure(extension, "approval", code, now)
            event(session, actor, "extension_capacity_failed", now)
            return session, extension
        extension.capacity_issue = ""
        extension.state = Extension.State.APPROVED
    elif action == "reject" and current == Extension.State.REVIEW:
        extension.state = Extension.State.REJECTED
        record_extension_failure(extension, "review", "lawyer_rejected", now)
    else:
        raise CapacityError("extension_state_conflict")
    extension.save(update_fields=["state", "response_deadline", "payment_deadline", "capacity_hold", "approved_restart_at", "previous_hold", "capacity_issue"])
    event(session, actor, "extension_" + action, now)
    return session, extension
