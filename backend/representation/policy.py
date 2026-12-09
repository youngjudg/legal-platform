from datetime import timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.sessions.models import Session
from django.utils.timezone import localdate, now

from identity.models import User
from qualification.models import Application
from qualification.policy import service_eligible
from payments.amounts import validate_amount
from scheduling.capacity import CapacityError

from .models import Presence

SERVICES = ("consultation", "representation", "petition", "complaint", "brief", "notice")
FILTERS = ("lowest", "highest", "blue", "online", "district", "province", "gender", "in_person")
CAPS = {"direct_hours": 24, "public_minutes": 30, "step_percent": 10, "steps": 5, "cap_percent": 50}


def policy():
    value = getattr(settings, "REPRESENTATION_POLICY", None)
    if (type(value) is not dict or set(value) != {*CAPS, "presence_seconds"}
            or any(type(n) is not int or n <= 0 for n in value.values())
            or any(value[key] > ceiling for key, ceiling in CAPS.items())
            or value["steps"] * value["step_percent"] != value["cap_percent"]
            or value["presence_seconds"] > 900):
        raise CapacityError("representation_policy_unconfigured", 503)
    return value


def quote(scope):
    catalog = getattr(settings, "REPRESENTATION_SYNTHETIC_TARIFFS", {})
    offer = catalog.get(scope) if isinstance(catalog, dict) else None
    if (type(offer) is not dict or set(offer) != {"version", "amount"}
            or not isinstance(offer["version"], str) or not 1 <= len(offer["version"]) <= 64):
        raise CapacityError("representation_tariff_unavailable", 503)
    return {"version": offer["version"], "base": str(validate_amount(offer["amount"]))}


def stage_amount(pricing, stage):
    amount, remainder = divmod(int(pricing["base"]) * (100 + stage * pricing["policy"]["step_percent"]), 100)
    if remainder:
        raise CapacityError("rounding_policy_required")
    return str(validate_amount(amount))


def online(lawyer, service, point=None):
    point = point or now()
    qualification = Application.objects.filter(
        user=lawyer, user__is_active=True, user__role=User.Role.LAWYER,
    ).first()
    if not qualification or not service_eligible(qualification, localdate(point, ZoneInfo("Asia/Tehran"))):
        return False

    cutoff = point - timedelta(seconds=policy()["presence_seconds"])
    sessions = Presence.objects.filter(lawyer=lawyer, seen_at__gt=cutoff, seen_at__lte=point, services__contains=[service])
    return Session.objects.filter(session_key__in=sessions.values("session_key"), expire_date__gt=point).exists()
