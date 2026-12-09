from datetime import timedelta
from hashlib import sha256

from django.conf import settings
from django.db import transaction
from django.utils.timezone import now

from communications.service import publish_recipient
from identity.models import User
from qualification.models import Application
from qualification.policy import badge_eligible, service_eligible
from scheduling.capacity import CapacityError

from .models import Event, Request, Round
from .policy import FILTERS, online, policy, quote, stage_amount


def eligible(lawyer_id, point, *, lock=False):
    candidates = Application.objects.filter(user_id=lawyer_id, user__is_active=True, user__role=User.Role.LAWYER)
    if lock:
        candidates = candidates.select_for_update(of=("self",))
    item = candidates.first()
    return item if item and service_eligible(item) else None


def matches(item, request, filters, point):
    profile = settings.REPRESENTATION_SYNTHETIC_PROFILES.get(str(item.user_id), {})
    return (
        (not filters.get("blue") or badge_eligible(item))
        and (not filters.get("online") or online(item.user_id, "representation", point))
        and (not filters.get("district") or (profile.get("district") == request.details["district"]
                                             and profile.get("province") == request.details["province"]))
        and (not filters.get("province") or profile.get("province") == request.details["province"])
        and (not filters.get("gender") or profile.get("gender") == filters["gender"])
        and (not filters.get("in_person") or profile.get("in_person") is True)
    )


def directory(request, filters, point):
    pricing = filters.get("lowest") or filters.get("highest")
    amount = quote(request.details["scope"])["base"] if pricing else None
    rows = []
    for item in Application.objects.filter(user__is_active=True, user__role=User.Role.LAWYER).select_related("user"):
        if service_eligible(item) and matches(item, request, filters, point):
            rows.append({"lawyer":str(item.user_id), "blue":badge_eligible(item),
                         "amount":amount, "status":"ONLINE" if online(item.user_id, "representation", point) else "OFFLINE"})
    return rank_directory(rows, filters, f"{request.pk}:{point.date()}")


def rank_directory(rows, filters, salt):
    descending = filters.get("highest")
    pricing = descending or filters.get("lowest")

    def rank(row):
        rotation = sha256((salt + row["lawyer"]).encode()).digest()
        if pricing:
            amount = row["amount"]
            return amount is None, 0 if amount is None else int(amount) * (-1 if descending else 1), rotation
        return not row["blue"], rotation

    return sorted(rows, key=rank)


def create_round(request, operation, data, point, config):
    last = request.rounds.order_by("-number").first()
    if not request.submitted_at or (last and last.state in ("selected", "reviewing")):
        raise CapacityError("invalid_transition")
    if last and last.state == "open":
        if point < last.deadline:
            raise CapacityError("invalid_transition")
        last.state = "expired"
        last.save(update_fields=["state"])
    number = last.number + 1 if last else 1
    filters = data.get("filters", {})
    lawyer = data.get("lawyer")
    amount = None
    stage = 0
    if request.method == "direct":
        if set(data) - {"action", "lawyer", "filters"}:
            raise CapacityError("invalid_input", 400)
        item = eligible(lawyer, point, lock=True) if lawyer else None
        if not item or not matches(item, request, filters, point):
            raise CapacityError("lawyer_unavailable")
        deadline = point + timedelta(hours=config["direct_hours"])
    else:
        if set(data) - {"action", "filters", "amount", "tariffVersion"}:
            raise CapacityError("invalid_input", 400)
        deadline = point + timedelta(minutes=config["public_minutes"])
        pricing = request.pricing
        if not pricing:
            pricing = {**quote(request.details["scope"]), "policy":config}
        elif pricing["policy"] != config:
            raise CapacityError("representation_policy_changed", 503)
        stage = last.stage + 1 if last and last.state == "expired" else last.stage if last else 0
        if number > 1 + config["steps"] or stage > config["steps"]:
            raise CapacityError("round_limit")
        amount = stage_amount(pricing, stage)
        auto = last and last.state == "expired" and request.pricing.get("consent_cap", 0) >= int(amount) and filters == request.filters
        if not auto and (data.get("amount") != amount or data.get("tariffVersion") != pricing["version"]):
            raise CapacityError("quote_confirmation_required")
        request.pricing = pricing
    request.filters = filters
    request.save(update_fields=["filters", "pricing"])
    return request.rounds.create(lawyer_id=lawyer, number=number, stage=stage, amount=amount,
                                 deadline=deadline, operation=operation, input=data)


@transaction.atomic
def command(actor, identifier, operation, data):
    request = Request.objects.select_for_update().filter(pk=identifier).first()
    owner = request and request.owner_id == actor.pk and actor.role == User.Role.CUSTOMER
    if not request or (not owner and actor.role != User.Role.LAWYER):
        raise CapacityError("not_found", 404)
    prior = Event.objects.filter(request=request, actor=actor, operation=operation).first()
    if prior:
        if prior.command != data:
            raise CapacityError("idempotency_conflict")
        return prior.result
    point = now()
    config = policy()
    action = data["action"]
    current = request.rounds.order_by("-number").first()
    if action == "submit" and owner and not request.submitted_at:
        request.submitted_at = point
        request.save(update_fields=["submitted_at"])
    elif action == "dispatch" and owner:
        current = create_round(request, operation, data, point, config)
    elif action in ("authorize", "revoke") and owner and request.method == "public" and request.pricing:
        if current and current.state in ("selected", "reviewing"):
            raise CapacityError("invalid_transition")
        if action == "authorize":
            cap = int(data["amount"])
            if not int(request.pricing["base"]) <= cap <= int(stage_amount(request.pricing, config["steps"])):
                raise CapacityError("invalid_consent_cap", 400)
            request.pricing["consent_cap"] = cap
        else:
            request.pricing.pop("consent_cap", None)
        request.save(update_fields=["pricing"])
    elif current and str(current.pk) == data.get("round"):
        if action == "cancel" and owner and current.state == "open" and point < current.deadline:
            current.state = "cancelled"
        elif not owner:
            item = eligible(actor.pk, point, lock=True)
            point = now()
            if action == "accept" and current.state == "open" and point < current.deadline and item and (
                (request.method == "direct" and current.lawyer_id == actor.pk) or
                (request.method == "public" and matches(item, request, request.filters, point))
            ):
                current.lawyer = actor
                current.state = "selected"
            elif action == "reject" and request.method == "direct" and current.lawyer_id == actor.pk and current.state == "open" and point < current.deadline:
                current.state = "rejected"
            elif action == "conflict" and current.lawyer_id == actor.pk and current.state == "selected":
                current.state = "reviewing" if item and data["decision"] == "clear" else "released"
            else:
                raise CapacityError("invalid_transition")
        else:
            raise CapacityError("invalid_transition")
        current.save(update_fields=["state", "lawyer"])
    else:
        raise CapacityError("invalid_transition")
    result = {"id":str(request.pk), "round":str(current.pk) if current else None,
              "state":current.state if current else "submitted",
              "amount":str(current.amount) if current and current.amount is not None else None}
    entry = Event.objects.create(request=request, actor=actor, operation=operation, command=data, result=result, at=point)
    recipient = current.lawyer_id if owner and current else request.owner_id if not owner else None
    if recipient:
        publish_recipient(recipient, f"representation:{entry.pk}", "representation_updated")
    return result
