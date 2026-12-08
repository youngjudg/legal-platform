"""Reconcile durable deadlines without relying on browser requests."""
from django.db import transaction
from django.db.models import Q
from django.utils.timezone import now

from consultations.models import Extension, Session
from consultations.service import effective_extension_state, record_expiry, release_interrupted_hold
from scheduling.capacity import lock_lawyer

from .service import enabled, publish


def publish_expiry(session, extension, reason, deadline):
    if deadline is not None:
        publish(session.reservation, f"expiry:{extension.pk}:{deadline.isoformat()}", reason)


@transaction.atomic
def reconcile_session(identifier):
    if not enabled():
        return
    session = Session.objects.filter(pk=identifier).select_related("reservation").first()
    if session is None:
        return
    lock_lawyer(session.reservation.lawyer_id)
    session.refresh_from_db()
    point = now()
    record_expiry(session, point)
    release_interrupted_hold(session, point)
    extensions = session.extensions.filter(due_extensions(point))
    for item in extensions.iterator(chunk_size=100):
        if effective_extension_state(item, session, point) != Extension.State.EXPIRED:
            continue
        if item.state == Extension.State.APPROVED:
            publish_expiry(session, item, "extension_payment_expired", item.payment_deadline)
        else:
            publish_expiry(session, item, "extension_response_expired", item.response_deadline)


def due_extensions(point, prefix=""):
    return (
        Q(**{f"{prefix}state__in": [Extension.State.WAITING, Extension.State.REVIEW],
             f"{prefix}response_deadline__lte": point})
        | Q(**{f"{prefix}state": Extension.State.APPROVED, f"{prefix}payment_deadline__lte": point})
    )

def reconcile_due():
    if not enabled():
        return
    point = now()
    ids = Session.objects.filter(
        Q(deadline__lte=point, ended_at__isnull=True)
        | due_extensions(point, "extensions__")
    ).order_by("pk").values_list("pk", flat=True).distinct()
    for identifier in ids.iterator(chunk_size=100):
        reconcile_session(identifier)
