import uuid

from django.conf import settings
from django.db import models

from scheduling.models import Reservation


class Session(models.Model):
    reservation = models.OneToOneField(Reservation, on_delete=models.PROTECT, primary_key=True)
    active_capacity = models.ForeignKey(Reservation, on_delete=models.PROTECT, null=True, related_name="+")
    scheduled_at = models.DateTimeField()
    lawyer_ready_at = models.DateTimeField(null=True)
    started_at = models.DateTimeField(null=True)
    deadline = models.DateTimeField(null=True)
    ended_at = models.DateTimeField(null=True)


class Extension(models.Model):
    class State(models.TextChoices):
        WAITING = "waiting"
        REVIEW = "review"
        APPROVED = "awaiting_payment"
        REAPPROVAL = "reapproval"
        APPLIED = "applied"
        REJECTED = "rejected"
        EXPIRED = "expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(Session, on_delete=models.PROTECT, related_name="extensions")
    request_key = models.UUIDField()
    minutes = models.PositiveSmallIntegerField()
    state = models.CharField(max_length=16, choices=State.choices)
    response_deadline = models.DateTimeField(null=True)
    payment_deadline = models.DateTimeField(null=True)
    capacity_hold = models.OneToOneField(Reservation, on_delete=models.PROTECT, null=True,
                                         related_name="consultation_extension")
    previous_hold = models.OneToOneField(Reservation, on_delete=models.PROTECT, null=True,
                                         related_name="superseded_consultation_hold")
    replaces = models.OneToOneField("self", on_delete=models.PROTECT, null=True, related_name="replacement")
    capacity_issue = models.CharField(max_length=32, blank=True)
    approved_restart_at = models.DateTimeField(null=True)
    applied_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["session", "request_key"], name="unique_session_extension_request"),
        ]


class ExtensionFailure(models.Model):
    extension = models.ForeignKey(Extension, on_delete=models.PROTECT, related_name="failures")
    operation = models.CharField(max_length=16)
    code = models.CharField(max_length=40)
    at = models.DateTimeField()


class SessionEvent(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    session = models.ForeignKey(Session, on_delete=models.PROTECT, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True)
    code = models.CharField(max_length=32)
    at = models.DateTimeField()
