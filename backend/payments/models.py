import uuid

from django.db import models
from django.db.models import Q


class Quote(models.Model):
    """Server-owned price snapshot. The prototype exposes no quote issuer."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reservation = models.OneToOneField("scheduling.Reservation", on_delete=models.PROTECT)
    amount_toman = models.PositiveBigIntegerField()
    tariff_version = models.CharField(max_length=32)
    expires_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(amount_toman__gt=0), name="payment_quote_positive"),
        ]


class Settlement(models.Model):
    """A committed simulated transaction. Its identifier is also the receipt ID."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    quote = models.OneToOneField(Quote, on_delete=models.PROTECT)
    amount_toman = models.PositiveBigIntegerField()
    tariff_version = models.CharField(max_length=32)
    paid_at = models.DateTimeField()
