from datetime import timedelta

from django.db import transaction

from scheduling.capacity import CapacityError, lock_lawyer

from .amounts import validate_amount
from .models import Quote, Tariff


@transaction.atomic
def add_tariff(actor, amount):
    lawyer = lock_lawyer(actor.pk)
    return Tariff.objects.create(lawyer=lawyer, amount_toman=validate_amount(amount))


def freeze_quote(reservation, channel):
    tariff = Tariff.objects.filter(lawyer=reservation.lawyer).order_by("-created_at", "-pk").first()
    if tariff is None:
        raise CapacityError("tariff_unavailable", 503)
    return Quote.objects.create(
        reservation=reservation, amount_toman=tariff.amount_toman,
        tariff_version=tariff.pk.hex, expires_at=reservation.start_before,
        duration_minutes=(reservation.slot.upper-reservation.slot.lower) // MINUTE, channel=channel,
    )



MINUTE = timedelta(minutes=1)


def quote_data(reservation):
    quote = Quote.objects.filter(reservation=reservation, duration_minutes__isnull=False).first()
    if quote is None:
        return None
    return {"amountToman": str(quote.amount_toman), "tariffVersion": quote.tariff_version,
            "channel": quote.channel, "durationMinutes": quote.duration_minutes}


def extension_price(reservation, minutes):
    quote = Quote.objects.filter(reservation=reservation, duration_minutes__gt=0).first()
    if quote is None:
        raise CapacityError("tariff_unavailable", 503)
    amount, remainder = divmod(quote.amount_toman * minutes, quote.duration_minutes)
    if remainder:
        raise CapacityError("rounding_policy_required")
    return quote, validate_amount(amount)
