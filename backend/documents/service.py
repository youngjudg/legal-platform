from hashlib import sha256
from hmac import compare_digest

from django.conf import settings
from django.db import transaction
from django.utils.timezone import now

from identity.models import User
from scheduling.capacity import CapacityError

from . import storage
from .models import Audit, Document, Grant, Version

PARTICIPANTS = (User.Role.CUSTOMER, User.Role.LAWYER)


def private_document(actor, identifier, *, require_owner=False):
    item = Document.objects.select_for_update().filter(pk=identifier).first()
    if (item is None or not actor.is_active or actor.role not in PARTICIPANTS
            or (require_owner and item.owner_id != actor.pk)):
        raise CapacityError("not_found", 404)
    return item


@transaction.atomic
def store(actor, classification, checked, identifier=None):
    if not actor.is_active or actor.role not in PARTICIPANTS:
        raise CapacityError("not_found", 404)
    existing = private_document(actor, identifier, require_owner=True) if identifier else None
    results = []
    for upload, media in checked:
        item = existing or Document.objects.create(owner=actor, classification=classification)
        latest = item.versions.order_by("-number").first()
        data = upload.read()
        if len(data) != upload.size:
            raise CapacityError("invalid_document_size", 413)
        version = item.versions.create(
            number=latest.number + 1 if latest else 1, media_type=media, size=len(data),
            digest=sha256(data).hexdigest(), structural_valid=True,
        )
        storage.put(version, data)
        item.save(update_fields=["updated_at"])
        Audit.objects.create(version=version, actor=actor, code="uploaded")
        from communications.service import publish_recipient

        publish_recipient(actor.pk, f"document:{version.pk}", "document_quarantined")
        results.append(version)
    return results


def can_read(actor, item, version):
    if item.owner_id == actor.pk:
        return True
    return actor.role == User.Role.LAWYER and Grant.objects.filter(
        version=version, recipient=actor, revoked_at__isnull=True,
        version__document__owner__role=User.Role.CUSTOMER,
    ).exists()


@transaction.atomic
def download(actor, identifier, number):
    item = private_document(actor, identifier)
    version = item.versions.filter(number=number).first()
    if (not version or not can_read(actor, item, version) or not version.structural_valid
            or version.security != Version.Security.SYNTHETIC_CLEAR
            or getattr(settings, "DOCUMENT_SYNTHETIC_DOWNLOADS", False) is not True):
        raise CapacityError("not_found", 404)
    data = storage.read(version)
    if data is None or len(data) != version.size or not compare_digest(sha256(data).hexdigest(), version.digest):
        raise CapacityError("document_unavailable", 503)
    Audit.objects.create(version=version, actor=actor, code="downloaded")
    return data


@transaction.atomic
def update_synthetic_grant(owner, identifier, number, recipient, *, revoke=False):
    """Internal fixture-only grant boundary pending a product sharing policy."""
    if getattr(settings, "DOCUMENT_SYNTHETIC_DOWNLOADS", False) is not True:
        raise CapacityError("not_found", 404)
    item = private_document(owner, identifier, require_owner=True)
    if owner.role != User.Role.CUSTOMER or recipient.role != User.Role.LAWYER or not recipient.is_active:
        raise CapacityError("not_found", 404)
    version = item.versions.filter(number=number).first()
    if version is None:
        raise CapacityError("not_found", 404)
    grant = Grant.objects.filter(version=version, recipient=recipient).first()
    if grant is None and not revoke:
        Grant.objects.create(version=version, recipient=recipient)
        Audit.objects.create(version=version, actor=owner, code="grant_created")
    elif grant and revoke and grant.revoked_at is None:
        grant.revoked_at = now()
        grant.save(update_fields=["revoked_at"])
        Audit.objects.create(version=version, actor=owner, code="grant_revoked")
