from datetime import timedelta

from django.conf import settings
from django.db import connection, transaction
from django.utils.timezone import now

from consultations.models import Session
from consultations.service import ended_at, owned_reservation
from documents.models import Document, Version
from documents.service import can_read
from identity.models import User
from scheduling.capacity import CapacityError, check_qualification, lock_lawyer

from .limits import account_lock, limit
from .models import Conversation, Message, Notice

SESSION_EVENTS = {
    "lawyer_ready", "session_started", "session_ended", "session_expired",
    "extension_requested", "extension_replaced", "extension_approve", "extension_reject",
    "extension_applied",
}


def enabled():
    return getattr(settings, "MESSAGING_SYNTHETIC_ENABLED", False) is True


@transaction.atomic
def publish_recipient(recipient, key, code):
    if not enabled():
        return
    # Allocate cursor IDs in commit order for each recipient. All publishers
    # that notify two participants acquire these locks in the same order.
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(18001, hashtext(%s))", [str(recipient)])
    Notice.objects.get_or_create(recipient_id=recipient, event_key=key, defaults={"code": code})


def publish(reservation, key, code, actor_id=None):
    for recipient in sorted((reservation.customer_id, reservation.lawyer_id), key=str):
        if recipient != actor_id:
            publish_recipient(recipient, key, code)


def active_context(actor, identifier):
    if not enabled():
        raise CapacityError("not_found", 404)
    reservation = owned_reservation(actor, identifier)
    lawyer = lock_lawyer(reservation.lawyer_id)
    check_qualification(lawyer)
    customer = User.objects.filter(pk=reservation.customer_id, is_active=True, role=User.Role.CUSTOMER).first()
    session = Session.objects.filter(pk=reservation.pk).first()
    point = now()
    if (customer is None or session is None or not session.started_at or ended_at(session, point)
            or (session.active_capacity_id and point < session.active_capacity.slot.lower)):
        raise CapacityError("conversation_unavailable")
    peer = lawyer if actor.pk == customer.pk else customer
    return session, peer, point


def attachment_version(identifier, actor, peer):
    if getattr(settings, "DOCUMENT_SYNTHETIC_DOWNLOADS", False) is not True:
        raise CapacityError("attachment_unavailable")
    doc_id = Version.objects.filter(pk=identifier).values_list("document_id", flat=True).first()
    document = Document.objects.select_for_update().filter(pk=doc_id).first()
    version = Version.objects.filter(pk=identifier, document=document).first()
    if (not version or not version.structural_valid or version.security != Version.Security.SYNTHETIC_CLEAR
            or not can_read(actor, document, version) or not can_read(peer, document, version)):
        raise CapacityError("attachment_unavailable")
    return version


def projection(message, actor, peer):
    attachment = None
    if message.attachment_id:
        try:
            version = attachment_version(message.attachment_id, actor, peer)
        except CapacityError:
            pass
        else:
            attachment = {"documentId": str(version.document_id), "version": version.number}
    return {
        "id": str(message.pk), "senderId": str(message.sender_id), "sequence": message.sequence,
        "text": message.text, "attachment": attachment, "createdAt": message.created_at,
        "deliveredAt": message.delivered_at, "readAt": message.read_at,
    }


@transaction.atomic
def send(actor, identifier, operation, text, attachment):
    session, peer, point = active_context(actor, identifier)
    maximum = limit("MESSAGING_MAX_CHARS")
    rate = limit("MESSAGING_SEND_PER_MINUTE")
    account_rate = limit("MESSAGING_ACCOUNT_SEND_PER_MINUTE")
    account_lock(actor.pk)
    point = now()
    if ended_at(session, point):
        raise CapacityError("conversation_unavailable")
    if len(text) > maximum or (not text.strip() and attachment is None) or "\x00" in text:
        raise CapacityError("invalid_message", 400)
    conversation, _ = Conversation.objects.get_or_create(session=session)
    prior = conversation.messages.filter(sender=actor, operation=operation).first()
    if prior:
        if prior.text != text or prior.attachment_id != attachment:
            raise CapacityError("idempotency_conflict")
        return projection(prior, actor, peer), False
    recent = Message.objects.filter(sender=actor, created_at__gte=point-timedelta(minutes=1))
    if recent.filter(conversation=conversation).count() >= rate or recent.count() >= account_rate:
        raise CapacityError("message_rate_limited", 429)
    version = attachment_version(attachment, actor, peer) if attachment else None
    last = conversation.messages.order_by("-sequence").values_list("sequence", flat=True).first()
    message = conversation.messages.create(sender=actor, operation=operation, text=text,
                                           attachment=version, sequence=(last or 0) + 1, created_at=point)
    publish(session.reservation, f"message:{message.pk}", "message_received", actor.pk)
    return projection(message, actor, peer), True


@transaction.atomic
def history(actor, identifier, after):
    session, peer, _ = active_context(actor, identifier)
    conversation = Conversation.objects.filter(session=session).first()
    if conversation is None:
        return {"conversationId": None, "messages": []}
    return {"conversationId": str(conversation.pk), "messages": [
        projection(item, actor, peer) for item in conversation.messages.filter(sequence__gt=after).order_by("sequence")[:limit("MESSAGING_PAGE_SIZE")]
    ]}


@transaction.atomic
def acknowledge(actor, identifier, message_id, action):
    session, peer, point = active_context(actor, identifier)
    item = Message.objects.filter(conversation__session=session, pk=message_id, sender=peer).first()
    if item is None:
        raise CapacityError("not_found", 404)
    if item.delivered_at is None:
        item.delivered_at = point
    if action == "read" and item.read_at is None:
        item.read_at = point
    item.save(update_fields=["delivered_at", "read_at"])
    return projection(item, actor, peer)
