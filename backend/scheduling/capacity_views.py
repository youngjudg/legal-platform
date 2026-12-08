from datetime import timedelta
from functools import wraps

from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User

from .capacity import CapacityError, add_window, claim, confirm, recover, remove_window
from .models import Reservation, WorkWindow
from .views import projection


class OffsetDateTime(serializers.DateTimeField):
    def to_internal_value(self, value):
        try:
            parsed = parse_datetime(value) if isinstance(value, str) else None
        except ValueError:
            parsed = None
        if not parsed or parsed.utcoffset() is None:
            self.fail("invalid", format="ISO 8601 with offset")
        return super().to_internal_value(value)


class WindowInput(serializers.Serializer):
    mode = serializers.ChoiceField(choices=("immediate", "scheduled"))
    start = OffsetDateTime()
    end = OffsetDateTime()


class HoldInput(WindowInput):
    channel = serializers.ChoiceField(choices=("text", "audio", "video"), required=False)
    lawyer = serializers.UUIDField()
    start = OffsetDateTime(required=False)
    end = OffsetDateTime(required=False)
    duration_seconds = serializers.IntegerField(min_value=1, max_value=2147483647, required=False)

    def validate(self, data):
        expected = {"mode", "lawyer"}
        expected |= {"duration_seconds"} if data["mode"] == "immediate" else {"start", "end"}
        if "channel" in data:
            expected.add("channel")
        if set(self.initial_data) != expected or set(data) != expected:
            raise serializers.ValidationError("Invalid request")
        return data


def for_role(*roles):
    def decorate(view):
        @wraps(view)
        def guarded(request, *args, **kwargs):
            if not request.user.is_authenticated:
                return Response({"code": "authentication_required"}, status=401)
            if request.user.role not in roles:
                return Response({"code": "forbidden"}, status=403)
            try:
                return view(request, *args, **kwargs)
            except CapacityError as error:
                return Response({"code": error.code}, status=error.status)
        return guarded
    return decorate


def window_data(item):
    return {"id": str(item.pk), "mode": item.mode,
            "start": item.slot.lower.isoformat(), "end": item.slot.upper.isoformat()}


def hold_data(item):
    from payments.pricing import quote_data

    return {"quote": quote_data(item),**projection(item), "state": item.state,
            "expiresAt": item.expires_at.isoformat() if item.expires_at else None}


@api_view(["GET", "POST"])
@for_role(User.Role.LAWYER)
def work_windows(request):
    if request.method == "GET":
        items = WorkWindow.objects.filter(lawyer=request.user, active=True).order_by("slot", "pk")
        return Response([window_data(item) for item in items])
    form = WindowInput(data=request.data)
    if not form.is_valid() or set(request.data) != set(form.fields):
        return Response({"code": "invalid_input"}, status=400)
    return Response(window_data(add_window(request.user, **form.validated_data)), status=201)


@api_view(["DELETE"])
@for_role(User.Role.LAWYER)
def work_window(request, identifier):
    remove_window(request.user, identifier)
    return Response(status=204)


@api_view(["POST"])
@for_role(User.Role.CUSTOMER)
def holds(request):
    form = HoldInput(data=request.data)
    key = serializers.UUIDField()
    try:
        request_key = key.run_validation(request.headers.get("Idempotency-Key"))
    except serializers.ValidationError:
        return Response({"code": "invalid_request_key"}, status=400)
    if not form.is_valid():
        return Response({"code": "invalid_input"}, status=400)
    data = form.validated_data
    seconds = data.pop("duration_seconds", 0)
    item, created = claim(request.user, data.pop("lawyer"), key=request_key,
                          duration=timedelta(seconds=seconds), **data)
    return Response(hold_data(item), status=201 if created else 200)


@api_view(["GET"])
@for_role(User.Role.CUSTOMER)
def recover_hold(request, identifier):
    return Response(hold_data(recover(request.user, identifier)))


@api_view(["POST"])
@for_role(User.Role.CUSTOMER)
def confirm_hold(request, identifier):
    if request.data:
        return Response({"code": "invalid_input"}, status=400)
    item = confirm(request.user, identifier)
    if item.state == Reservation.State.EXPIRED:
        return Response({"code": "hold_expired"}, status=409)
    return Response(hold_data(item))
