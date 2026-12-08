import uuid

from django.conf import settings
from django.db import models


class Document(models.Model):
    class Classification(models.TextChoices):
        IDENTITY = "identity"
        PROFESSIONAL = "professional"
        QUALIFICATION = "qualification"
        CONSULTATION = "consultation"
        CASE = "case"
        PLEADING = "pleading"
        CONTRACT = "contract"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    classification = models.CharField(max_length=16, choices=Classification.choices)
    # Reserved for a future server-verified service/case integration.
    context_id = models.UUIDField(null=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class Version(models.Model):
    class Security(models.TextChoices):
        QUARANTINED = "quarantined"
        SYNTHETIC_CLEAR = "synthetic_clear"
        BLOCKED = "blocked"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    document = models.ForeignKey(Document, on_delete=models.PROTECT, related_name="versions")
    number = models.PositiveIntegerField()
    media_type = models.CharField(max_length=100)
    size = models.PositiveIntegerField()
    digest = models.CharField(max_length=64)
    structural_valid = models.BooleanField(default=False)
    security = models.CharField(max_length=16, choices=Security.choices, default=Security.QUARANTINED)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["document", "number"], name="document_version_unique")]


class Content(models.Model):
    version = models.OneToOneField(Version, primary_key=True, on_delete=models.PROTECT)
    data = models.BinaryField()


class Grant(models.Model):
    version = models.ForeignKey(Version, on_delete=models.PROTECT)
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    created_at = models.DateTimeField(auto_now_add=True)
    revoked_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["version", "recipient"], name="document_grant_unique")]


class Audit(models.Model):
    version = models.ForeignKey(Version, on_delete=models.PROTECT)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    code = models.CharField(max_length=20)
    at = models.DateTimeField(auto_now_add=True)
