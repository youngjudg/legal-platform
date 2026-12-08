from datetime import timedelta

from django.db import transaction
from django.utils.timezone import now as server_now
from psycopg.types.range import Range

from consultations.models import Extension
from consultations.policy import SESSION_DURATION, extension_policy
from consultations.service import (
    effective_extension_state, ended_at, enforce_start_window, event, first_session_end, lock_context,
    owned_reservation, record_expiry, record_extension_failure, require_available,
)
from foundation.errors import database_failure_code
from scheduling.capacity import CapacityError, check_qualification, lock_lawyer
from scheduling.models import Reservation

from .models import ExtensionSettlement, Quote, Settlement
from .pricing import extension_price


def settled(reservation):
    return Settlement.objects.filter(quote__reservation=reservation).exists()


@transaction.atomic
def simulate(actor, identifier, outcome):
    reservation = owned_reservation(actor, identifier)
    lawyer = lock_lawyer(reservation.lawyer_id)
    reservation.refresh_from_db()
    quote = Quote.objects.select_for_update().filter(reservation=reservation).first()
    if quote is None:
        raise CapacityError("tariff_unavailable", 503)

    receipt = Settlement.objects.filter(quote=quote).first()
    if receipt is not None:
        return receipt, False
    if reservation.mode == Reservation.Mode.UNKNOWN:
        raise CapacityError("booking_mode_unknown")

    check_qualification(lawyer)
    now = server_now()
    enforce_start_window(reservation, now)
    if quote.expires_at <= now:
        raise CapacityError("quote_expired")
    if outcome == "declined":
        raise CapacityError("simulation_declined")
    start = max(now, reservation.slot.lower)
    require_available(reservation, Range(start, start + SESSION_DURATION, "[)"), now,
                      replacing_booking=True)
    # The receipt and successful payment state are the same committed row.
    receipt = Settlement.objects.create(
        quote=quote, amount_toman=quote.amount_toman, tariff_version=quote.tariff_version, paid_at=now,
    )
    from communications.service import publish

    publish(reservation, f"payment:{receipt.pk}", "simulated_payment_succeeded")
    return receipt, True


def recover(actor, identifier):
    reservation = owned_reservation(actor, identifier)
    receipt = Settlement.objects.filter(quote__reservation=reservation).first()
    if receipt is None:
        raise CapacityError("not_found", 404)
    return receipt


def extension_receipt(actor, identifier, extension_id):
    reservation = owned_reservation(actor, identifier)
    receipt = ExtensionSettlement.objects.filter(
        extension_id=extension_id, extension__session_id=reservation.pk,
    ).first()
    if receipt is None:
        raise CapacityError("not_found", 404)
    return receipt


def simulate_extension(actor, identifier, extension_id, outcome, approval_id=None):
    with transaction.atomic():
        reservation, session, lawyer = lock_context(actor, identifier)
        extension = session.extensions.filter(pk=extension_id).first()
        if extension is None:
            raise CapacityError("not_found", 404)
        receipt = ExtensionSettlement.objects.filter(extension=extension).first()
        if receipt is not None:
            return receipt, False
        failure = None
        try:
            with transaction.atomic():
                check_qualification(lawyer)
                now = server_now()
                return settle_extension(actor, reservation, session, lawyer, extension, outcome, approval_id, now)
        except Exception as error:
            failure = error
            now = server_now()
            if isinstance(error, CapacityError):
                code = error.code
                if code == "extension_not_payable" and extension.payment_deadline and now >= extension.payment_deadline:
                    code = "payment_timeout"
            else:
                code = "temporarily_unavailable" if database_failure_code(error) else "internal_error"
            record_extension_failure(extension, "payment", code, now)
    raise failure


def settle_extension(actor, reservation, session, lawyer, extension, outcome, approval_id, now):
    policy = extension_policy()
    current = effective_extension_state(extension, session, now)
    if current == Extension.State.REAPPROVAL:
        raise CapacityError("extension_hold_mismatch")
    if current != Extension.State.APPROVED:
        raise CapacityError("extension_not_payable")
    hold = extension.capacity_hold
    if ((extension.previous_hold_id or approval_id is not None)
            and approval_id != extension.capacity_hold_id):
        raise CapacityError("extension_approval_changed")
    if (hold is None or hold.state != Reservation.State.HELD or hold.expires_at is None
            or hold.expires_at <= now or hold.expires_at != extension.payment_deadline
            or hold.operational_slot is not None
            or hold.customer_id != actor.pk or hold.lawyer_id != lawyer.pk or hold.mode != reservation.mode):
        raise CapacityError("extension_hold_invalid")
    if now >= hold.slot.lower:
        raise CapacityError("extension_hold_mismatch")
    if not settled(reservation):
        raise CapacityError("payment_required")
    quote, amount = extension_price(reservation, extension.minutes)
    if outcome == "declined":
        raise CapacityError("simulation_declined")

    stop = ended_at(session, now)
    if stop is None:
        lower = session.deadline
    elif extension.approved_restart_at is None or now > extension.approved_restart_at:
        raise CapacityError("extension_hold_mismatch")
    else:
        lower = extension.approved_restart_at
        if lower - first_session_end(session, stop) > policy["max_restart"]:
            raise CapacityError("restart_too_late")
    upper = lower + timedelta(minutes=extension.minutes)
    slot = Range(lower, upper, "[)")
    # Approval is for the exact held interval. Availability alone cannot
    # authorize substituting a new interval when the session clock advances.
    if slot != hold.slot:
        raise CapacityError("extension_hold_mismatch")
    require_available(reservation, hold.slot, now, replacing_hold=hold.pk)
    if stop is None:
        allocation = session.active_capacity or reservation
        # Transfer an adjacent hold to the active allocation without changing
        # its historical booked interval. The exclusion constraint stays on.
        hold.state = Reservation.State.EXPIRED
        hold.save(update_fields=["state"])
        allocation.operational_slot = Range(allocation.operational_slot.lower, upper, "[)")
        allocation.save(update_fields=["operational_slot"])
    else:
        record_expiry(session, now)
        hold.operational_slot = hold.slot
        hold.state = Reservation.State.CONFIRMED
        hold.expires_at = None
        hold.save(update_fields=["operational_slot", "state", "expires_at"])
        session.active_capacity = hold

    session.deadline, session.ended_at = upper, None
    session.save(update_fields=["deadline", "ended_at", "active_capacity"])
    extension.state, extension.applied_at = Extension.State.APPLIED, now
    extension.save(update_fields=["state", "applied_at"])
    receipt = ExtensionSettlement.objects.create(
        extension=extension, amount_toman=amount, tariff_version=quote.tariff_version, paid_at=now,
    )
    event(session, actor, "extension_applied", now)
    return receipt, True
