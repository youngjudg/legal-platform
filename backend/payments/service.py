from django.db import transaction
from django.utils.timezone import now as server_now
from psycopg.types.range import Range

from consultations.policy import SESSION_DURATION
from consultations.service import enforce_start_window, owned_reservation, require_available
from scheduling.capacity import CapacityError, check_qualification, lock_lawyer
from scheduling.models import Reservation

from .models import Quote, Settlement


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
    return receipt, True


def recover(actor, identifier):
    reservation = owned_reservation(actor, identifier)
    receipt = Settlement.objects.filter(quote__reservation=reservation).first()
    if receipt is None:
        raise CapacityError("not_found", 404)
    return receipt
