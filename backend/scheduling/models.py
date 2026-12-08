import uuid

from django.conf import settings
from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import DateTimeRangeField, RangeOperators
from django.db import models
from django.db.models import Q
from django.db.models.functions import Coalesce


def occupied_range():
    return Coalesce("operational_slot", "slot", output_field=DateTimeRangeField())


class Reservation(models.Model):
    class Mode(models.TextChoices):
        UNKNOWN = "unknown"
        IMMEDIATE = "immediate"
        SCHEDULED = "scheduled"

    class State(models.TextChoices):
        HELD = "held"
        CONFIRMED = "confirmed"
        EXPIRED = "expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                                 related_name="customer_reservations")
    lawyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
                               related_name="lawyer_reservations")
    slot = DateTimeRangeField()
    start_before = models.DateTimeField(null=True)
    operational_slot = DateTimeRangeField(null=True)
    mode = models.CharField(max_length=9, choices=Mode.choices, default=Mode.UNKNOWN)
    state = models.CharField(max_length=9, choices=State.choices, default=State.CONFIRMED)
    expires_at = models.DateTimeField(null=True)
    request_key = models.UUIDField(null=True)
    request_fingerprint = models.CharField(max_length=64, blank=True)
    note = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            ExclusionConstraint(name="no_overlapping_lawyer_capacity",
                                expressions=[("lawyer", RangeOperators.EQUAL),
                                             (occupied_range(), RangeOperators.OVERLAPS)],
                                condition=Q(state__in=["held", "confirmed"])),
            models.UniqueConstraint(fields=["customer", "request_key"], name="unique_capacity_request"),
            models.CheckConstraint(condition=Q(mode__in=["unknown", "immediate", "scheduled"]),
                                   name="reservation_mode_valid"),
            models.CheckConstraint(
                condition=Q(state="confirmed", expires_at__isnull=True)
                | Q(state__in=["held", "expired"], expires_at__isnull=False),
                name="capacity_state_has_valid_deadline",
            ),
        ]


class WorkWindow(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lawyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    slot = DateTimeRangeField()
    mode = models.CharField(max_length=9, choices=[("immediate", "Immediate"), ("scheduled", "Scheduled")])
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [
            ExclusionConstraint(name="no_overlapping_work_windows",
                                expressions=[("lawyer", RangeOperators.EQUAL),
                                             ("mode", RangeOperators.EQUAL),
                                             ("slot", RangeOperators.OVERLAPS)],
                                condition=Q(active=True)),
        ]
