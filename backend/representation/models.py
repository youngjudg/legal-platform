import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class Request(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    operation = models.UUIDField()
    details = models.JSONField()
    document = models.ForeignKey("documents.Version", null=True, on_delete=models.PROTECT)
    method = models.CharField(max_length=8)
    submitted_at = models.DateTimeField(null=True)
    filters = models.JSONField(default=dict)
    pricing = models.JSONField(default=dict)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "operation"], name="representation_request_operation")]


class Round(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    request = models.ForeignKey(Request, related_name="rounds", on_delete=models.PROTECT)
    lawyer = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT)
    operation = models.UUIDField()
    input = models.JSONField()
    number = models.PositiveIntegerField()
    stage = models.PositiveSmallIntegerField(default=0)
    amount = models.PositiveBigIntegerField(null=True)
    deadline = models.DateTimeField()
    state = models.CharField(max_length=16, default="open")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["request", "number"], name="representation_round_number"),
            models.UniqueConstraint(fields=["request", "operation"], name="representation_round_operation"),
            models.UniqueConstraint(fields=["request"], condition=Q(state__in=["open", "selected", "reviewing"]),
                                    name="representation_one_active_round"),
        ]


class Event(models.Model):
    id = models.BigAutoField(primary_key=True)
    request = models.ForeignKey(Request, on_delete=models.PROTECT)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    operation = models.UUIDField()
    command = models.JSONField()
    result = models.JSONField()
    at = models.DateTimeField()

    class Meta:
        constraints = [models.UniqueConstraint(fields=["request", "actor", "operation"], name="representation_event_operation")]


class Presence(models.Model):
    session_key = models.CharField(max_length=40, primary_key=True)
    lawyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    services = models.JSONField()
    seen_at = models.DateTimeField()
