from zoneinfo import ZoneInfo

from django.db import IntegrityError, transaction
from django.utils import timezone
from psycopg.types.range import Range
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User
from qualification.models import Application
from qualification.policy import service_eligible

from .models import Reservation


class BookingInput(serializers.Serializer):
    lawyer = serializers.UUIDField()
    start = serializers.DateTimeField()
    end = serializers.DateTimeField()


class EditInput(serializers.Serializer):
    note = serializers.CharField(max_length=120, allow_blank=True)


def projection(item):
    tehran = ZoneInfo("Asia/Tehran")
    return {"id": str(item.pk), "start": item.slot.lower.astimezone(tehran).isoformat(),
            "end": item.slot.upper.astimezone(tehran).isoformat(), "note": item.note}


@api_view(["POST"])
def create(request):
    if not request.user.is_authenticated:
        return Response({"code": "authentication_required"}, status=401)
    if request.user.role != User.Role.CUSTOMER:
        return Response({"code": "forbidden"}, status=403)
    serializer = BookingInput(data=request.data)
    if not serializer.is_valid() or set(request.data) != {"lawyer", "start", "end"}:
        return Response({"code": "invalid_input"}, status=400)
    data = serializer.validated_data
    if data["start"] < timezone.now() or data["end"] <= data["start"]:
        return Response({"code": "invalid_interval"}, status=400)
    try:
        with transaction.atomic():
            # Serialize claims for this lawyer; the database constraint remains authoritative.
            lawyer = User.objects.select_for_update().filter(
                pk=data["lawyer"], role=User.Role.LAWYER, is_active=True
            ).first()
            if lawyer is None:
                return Response({"code": "not_found"}, status=404)
            qualification = Application.objects.select_for_update().filter(user=lawyer).first()
            if qualification is None or not service_eligible(qualification):
                return Response({"code": "lawyer_unavailable"}, status=409)
            item = Reservation.objects.create(customer=request.user, lawyer=lawyer,
                                               slot=Range(data["start"], data["end"], "[)"))
    except IntegrityError as error:
        if getattr(getattr(error.__cause__, "diag", None), "constraint_name", None) != "no_overlapping_lawyer_capacity":
            raise
        return Response({"code": "capacity_conflict"}, status=409)
    return Response(projection(item), status=201)


@api_view(["GET", "PATCH"])
def detail(request, reservation_id):
    if not request.user.is_authenticated:
        return Response({"code": "authentication_required"}, status=401)
    role = request.user.role
    if role == User.Role.CUSTOMER:
        scope = {"customer": request.user}
    elif role == User.Role.LAWYER and request.method == "GET":
        scope = {"lawyer": request.user}
    else:
        return Response({"code": "forbidden"}, status=403)
    item = Reservation.objects.filter(pk=reservation_id, **scope).first()
    if item is None:
        return Response({"code": "not_found"}, status=404)
    if request.method == "PATCH":
        serializer = EditInput(data=request.data)
        if not serializer.is_valid() or set(request.data) != {"note"}:
            return Response({"code": "invalid_input"}, status=400)
        item.note = serializer.validated_data["note"]
        item.save(update_fields=["note"])
    return Response(projection(item))
