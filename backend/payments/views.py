from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User
from scheduling.capacity import CapacityError
from scheduling.capacity_views import for_role

from . import service


@api_view(["GET", "POST"])
@for_role(User.Role.CUSTOMER)
def receipt(request, identifier):
    if getattr(settings, "SIMULATED_PAYMENTS_ENABLED", False) is not True:
        raise CapacityError("simulation_disabled", 503)
    if request.method == "POST":
        data = request.data
        if not isinstance(data, dict) or set(data) != {"outcome"} or data["outcome"] not in ("approved", "declined"):
            raise CapacityError("invalid_input", 400)
        item, created = service.simulate(request.user, identifier, data["outcome"])
    else:
        item, created = service.recover(request.user, identifier), False
    return Response({
        "receiptId": str(item.pk), "amountToman": item.amount_toman,
        "paidAt": item.paid_at, "simulated": True,
    }, status=201 if created else 200)
