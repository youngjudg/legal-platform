import uuid

from django.db import models
from django.db.models import Q


class Quote(models.Model):
    """Server-owned price snapshot. Fixed when a reservation is created."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    reservation = models.OneToOneField("scheduling.Reservation", on_delete=models.PROTECT)
    amount_toman = models.PositiveBigIntegerField()
    tariff_version = models.CharField(max_length=32)
    expires_at = models.DateTimeField()
    duration_minutes = models.PositiveSmallIntegerField(null=True)
    channel = models.CharField(max_length=8, blank=True)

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


class Tariff(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lawyer = models.ForeignKey("identity.User", on_delete=models.PROTECT)
    amount_toman = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(amount_toman__gt=0), name="tariff_positive"),
        ]


class ExtensionSettlement(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    extension = models.OneToOneField("consultations.Extension", on_delete=models.PROTECT)
    amount_toman = models.PositiveBigIntegerField()
    tariff_version = models.CharField(max_length=32)
    paid_at = models.DateTimeField()
