from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from documents.service import PARTICIPANTS
from scheduling.capacity import CapacityError
from scheduling.capacity_views import for_role

from . import service
from .limits import limit
from .models import Notice

PRIVATE = {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}


def guard_body(request):
    if not service.enabled():
        raise CapacityError("not_found", 404)
    length = request.META.get("CONTENT_LENGTH", "")
    if not length.isascii() or not length.isdecimal() or len(length) > 10:
        raise CapacityError("invalid_content_length", 400)
    if int(length) > limit("MESSAGING_MAX_REQUEST_BYTES"):
        raise CapacityError("message_body_too_large", 413)


class SendInput(serializers.Serializer):
    operation = serializers.UUIDField()
    text = serializers.CharField(allow_blank=True, trim_whitespace=False, max_length=16384)
    attachment = serializers.UUIDField(required=False)


def cursor(request):
    value = request.query_params.get("after", "0")
    if len(value) > 19 or not value.isascii() or not value.isdecimal() or int(value) > 2**63 - 1:
        raise CapacityError("invalid_cursor", 400)
    return int(value)


@api_view(["GET", "POST"])
@for_role(*PARTICIPANTS)
def messages(request, identifier):
    if request.method == "GET":
        return Response(service.history(request.user, identifier, cursor(request)), headers=PRIVATE)
    guard_body(request)
    form = SendInput(data=request.data)
    if not isinstance(request.data, dict) or set(request.data) - set(form.fields) or not form.is_valid():
        raise CapacityError("invalid_input", 400)
    data = form.validated_data
    result, created = service.send(request.user, identifier, data["operation"], data["text"], data.get("attachment"))
    return Response(result, status=201 if created else 200, headers=PRIVATE)


@api_view(["POST"])
@for_role(*PARTICIPANTS)
def acknowledge(request, identifier, message_id):
    guard_body(request)
    if not isinstance(request.data, dict) or set(request.data) != {"action"} or request.data["action"] not in ("received", "read"):
        raise CapacityError("invalid_input", 400)
    return Response(service.acknowledge(request.user, identifier, message_id, request.data["action"]), headers=PRIVATE)


@api_view(["GET"])
@for_role(*PARTICIPANTS)
def notices(request):
    if not service.enabled():
        raise CapacityError("not_found", 404)
    items = Notice.objects.filter(recipient=request.user, pk__gt=cursor(request)).order_by("pk")[:limit("MESSAGING_PAGE_SIZE")]
    return Response(list(items.values("id", "code", "created_at")), headers=PRIVATE)
