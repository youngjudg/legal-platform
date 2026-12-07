import uuid

from django.conf import settings
from django.db import models


class Application(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    number = models.CharField(max_length=30)
    authority = models.CharField(max_length=12)
    branch = models.CharField(max_length=60)
    status = models.CharField(max_length=16, default="pending")
    license_status = models.CharField(max_length=16, default="pending")
    first_issue = models.DateField()
    expires = models.DateField()
    renewed = models.DateField(null=True)
    proposed_expiry = models.DateField(null=True)
    proposed_renewal = models.DateField(null=True)
    internship_start = models.DateField(null=True)
    internship_end = models.DateField(null=True)
    degree = models.CharField(max_length=12)
    cases = models.PositiveIntegerField()
    disciplinary_clear = models.BooleanField()
    form = models.JSONField(default=dict)
    badge_approved = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["authority", "branch", "number"], name="unique_professional_license"),
        ]
        permissions = [("review_qualification", "Can review synthetic lawyer qualifications")]


class ReviewEvent(models.Model):
    application = models.ForeignKey(Application, on_delete=models.PROTECT, related_name="events")
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    action = models.CharField(max_length=30)
    reason = models.CharField(max_length=32)
    policy_version = models.CharField(max_length=20)
    at = models.DateTimeField(auto_now_add=True)
    experience_snapshot = models.JSONField(null=True, editable=False)


class InactivePeriod(models.Model):
    application = models.ForeignKey(Application, on_delete=models.PROTECT, related_name="inactive_periods")
    start = models.DateField()
    end = models.DateField(null=True)
