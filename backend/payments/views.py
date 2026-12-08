from django.conf import settings
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User
from scheduling.capacity import CapacityError
from scheduling.capacity_views import for_role

from . import service
from .models import Tariff
from .pricing import add_tariff


def require_simulation():
    if getattr(settings, "SIMULATED_PAYMENTS_ENABLED", False) is not True:
        raise CapacityError("simulation_disabled", 503)


def outcome(request, *, extension=False):
    data = request.data
    fields = {"outcome", "approvalId"} if extension else {"outcome"}
    if (not isinstance(data, dict) or not set(data) <= fields
            or data.get("outcome") not in ("approved", "declined")):
        raise CapacityError("invalid_input", 400)
    return data["outcome"]


def receipt_response(item, created):
    return Response({
        "receiptId": str(item.pk), "amountToman": item.amount_toman,
        "paidAt": item.paid_at, "simulated": True,
    }, status=201 if created else 200, headers={"Cache-Control": "no-store"})


@api_view(["GET", "POST"])
@for_role(User.Role.CUSTOMER)
def receipt(request, identifier):
    require_simulation()
    if request.method == "POST":
        return receipt_response(*service.simulate(request.user, identifier, outcome(request)))
    return receipt_response(service.recover(request.user, identifier), False)


@api_view(["GET", "POST"])
@for_role(User.Role.CUSTOMER)
def extension_payment(request, identifier, extension_id):
    require_simulation()
    if request.method == "POST":
        result = outcome(request, extension=True)
        try:
            approval_id = serializers.UUIDField().run_validation(request.data["approvalId"]) if "approvalId" in request.data else None
        except serializers.ValidationError as error:
            raise CapacityError("invalid_input", 400) from error
        return receipt_response(*service.simulate_extension(request.user, identifier, extension_id, result, approval_id))
    return receipt_response(service.extension_receipt(request.user, identifier, extension_id), False)


def tariff_data(item):
    return {"version": item.pk.hex, "amountToman": item.amount_toman, "createdAt": item.created_at}


@api_view(["GET", "POST"])
@for_role(User.Role.LAWYER)
def tariffs(request):
    if request.method == "GET":
        items = Tariff.objects.filter(lawyer=request.user).order_by("-created_at", "-pk")
        return Response([tariff_data(item) for item in items])
    if not isinstance(request.data, dict) or set(request.data) != {"amountToman"}:
        raise CapacityError("invalid_input", 400)
    try:
        amount = serializers.IntegerField(min_value=1, max_value=9223372036854775807).run_validation(
            request.data["amountToman"]
        )
    except serializers.ValidationError as error:
        raise CapacityError("invalid_input", 400) from error
    return Response(tariff_data(add_tariff(request.user, amount)), status=201)
