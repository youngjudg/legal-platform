from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User
from scheduling.capacity_views import for_role

from . import service
from .models import Session
from .policy import EXTENSION_LENGTHS

CUSTOMER = User.Role.CUSTOMER
LAWYER = User.Role.LAWYER


def extension_data(extension, session, now):
    from payments.pricing import extension_price
    from scheduling.capacity import CapacityError

    try:
        _, amount = extension_price(session.reservation, extension.minutes)
    except CapacityError:
        amount = None
    slot = extension.capacity_hold.slot if extension.capacity_hold_id else None
    failures = list(extension.failures.order_by("at", "pk").values("operation", "code", "at"))
    reason = service.extension_reason(extension, session, now)
    if reason in ("lawyer_response_timeout", "payment_timeout"):
        deadline = extension.response_deadline if reason == "lawyer_response_timeout" else extension.payment_deadline
        expiry = {"operation": "lifecycle", "code": reason, "at": deadline}
        if expiry not in failures:
            failures.append(expiry)
            failures.sort(key=lambda failure: failure["at"])
    if extension.capacity_issue and not any(
        item["operation"] == "approval" and item["code"] == extension.capacity_issue for item in failures
    ):
        failures.insert(0, {"operation": "approval", "code": extension.capacity_issue, "at": None})
    return {"failures": failures, "reason": reason,
            "replacesId": str(extension.replaces_id) if extension.replaces_id else None,
            "approvalId": str(extension.capacity_hold_id) if extension.capacity_hold_id else None,
            "startsAt": slot.lower if slot else None, "endsAt": slot.upper if slot else None,
            "amountToman": str(amount) if amount is not None else None, "id": str(extension.pk), "state": service.effective_extension_state(extension, session, now),
            "minutes": extension.minutes, "responseDeadline": extension.response_deadline,
            "paymentDeadline": extension.payment_deadline}


def session_data(reservation, session):
    now = service.server_now()
    stopped = service.ended_at(session, now) if session else None
    started = session.started_at if session else None
    resume_at = session.active_capacity.slot.lower if session and session.active_capacity_id else None
    if stopped:
        state = "ended"
    elif resume_at and now < resume_at:
        state = "scheduled"
    elif started:
        state = "active"
    else:
        state = "scheduled" if reservation.start_before and now < reservation.start_before else "expired"
    return {
        "reservationId": str(reservation.pk), "mode": reservation.mode, "state": state,
        "scheduledAt": session.scheduled_at if session else reservation.slot.lower,
        "resumesAt": resume_at, "lawyerReadyAt": session.lawyer_ready_at if session else None,
        "startedAt": started, "deadline": session.deadline if session else None, "endedAt": stopped,
        "extensions": [extension_data(item, session, now) for item in session.extensions.order_by("created_at")]
        if session else [],
        "history": list(session.events.order_by("at", "pk").values("code", "at")) if session else [],
    }


@api_view(["GET"])
@for_role(CUSTOMER, LAWYER)
def recover(request, identifier):
    reservation = service.owned_reservation(request.user, identifier)
    from communications.expiry import reconcile_session

    reconcile_session(reservation.pk)
    session = Session.objects.filter(pk=reservation.pk).first()
    return Response(session_data(reservation, session))


def action_view(command, *roles):
    @api_view(["POST"])
    @for_role(*roles)
    def action(request, identifier):
        if request.data:
            return Response({"code": "invalid_input"}, status=400)
        session = command(request.user, identifier)
        return Response(session_data(session.reservation, session))
    return action


start = action_view(service.start, CUSTOMER)
ready = action_view(service.ready, LAWYER)
end = action_view(service.end, CUSTOMER, LAWYER)


class ExtensionInput(serializers.Serializer):
    minutes = serializers.ChoiceField(choices=EXTENSION_LENGTHS)


@api_view(["POST"])
@for_role(CUSTOMER)
def request_extension(request, identifier):
    form = ExtensionInput(data=request.data)
    try:
        key = serializers.UUIDField().run_validation(request.headers.get("Idempotency-Key"))
    except serializers.ValidationError:
        return Response({"code": "invalid_request_key"}, status=400)
    if not form.is_valid() or set(request.data) != {"minutes"}:
        return Response({"code": "invalid_input"}, status=400)
    session, extension, created = service.request_extension(
        request.user, identifier, key, form.validated_data["minutes"],
    )
    return Response(extension_data(extension, session, service.server_now()), status=201 if created else 200)


@api_view(["POST"])
@for_role(LAWYER)
def review_extension(request, identifier, extension_id):
    form = serializers.ChoiceField(choices=("available", "approve", "reject"))
    try:
        action = form.run_validation(request.data.get("action") if isinstance(request.data, dict) else None)
    except serializers.ValidationError:
        return Response({"code": "invalid_input"}, status=400)
    fields = set(request.data)
    if fields != {"action"} and (action != "approve" or fields != {"action", "restartAt"}):
        return Response({"code": "invalid_input"}, status=400)
    try:
        restart_at = serializers.DateTimeField().run_validation(request.data["restartAt"]) if "restartAt" in fields else None
    except serializers.ValidationError:
        return Response({"code": "invalid_input"}, status=400)
    session, extension = service.review_extension(
        request.user, identifier, extension_id, action, restart_at, report_capacity=True,
    )
    if action == "approve" and extension.capacity_issue:
        return Response({"code": extension.capacity_issue}, status=409)
    return Response(extension_data(extension, session, service.server_now()))
