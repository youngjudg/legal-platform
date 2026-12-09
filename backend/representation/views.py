from django.db import transaction
from django.db.models import Q
from django.utils.timezone import now
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from django.conf import settings
from documents.models import Version
from identity.models import User
from payments.amounts import parse_amount
from scheduling.capacity import CapacityError
from scheduling.capacity_views import for_role

from . import service
from .models import Presence, Request
from .policy import SERVICES, policy, quote, stage_amount

CUSTOMER, LAWYER = User.Role.CUSTOMER, User.Role.LAWYER
PRIVATE = {"Cache-Control": "private, no-store"}


class Draft(serializers.Serializer):
    method = serializers.ChoiceField(choices=("direct", "public"))
    subject = serializers.CharField(max_length=100)
    caseType = serializers.CharField(max_length=80)
    caseStage = serializers.CharField(max_length=80)
    province = serializers.CharField(max_length=80)
    district = serializers.CharField(max_length=80)
    summary = serializers.CharField(max_length=2000)
    scope = serializers.CharField(max_length=200)
    opposingParty = serializers.CharField(max_length=200, required=False)
    caseNumber = serializers.CharField(max_length=100, required=False)
    declaredDeadline = serializers.DateField(required=False)
    document = serializers.UUIDField(required=False)


class Filters(serializers.Serializer):
    lowest = serializers.BooleanField(required=False)
    highest = serializers.BooleanField(required=False)
    blue = serializers.BooleanField(required=False)
    online = serializers.BooleanField(required=False)
    district = serializers.BooleanField(required=False)
    province = serializers.BooleanField(required=False)
    gender = serializers.ChoiceField(choices=("woman", "man"), required=False)
    in_person = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if attrs.get("lowest") and attrs.get("highest"):
            raise serializers.ValidationError("conflicting prices")
        return attrs


def validate(serializer, data):
    if not isinstance(data, dict) or set(data) - set(serializer.fields) or not serializer.is_valid():
        raise CapacityError("invalid_input", 400)
    return serializer.validated_data


def enabled():
    if getattr(settings, "REPRESENTATION_SYNTHETIC_ENABLED", False) is not True:
        raise CapacityError("not_found", 404)


def key(request):
    try:
        return serializers.UUIDField().run_validation(request.headers.get("Idempotency-Key"))
    except serializers.ValidationError as error:
        raise CapacityError("invalid_request_key", 400) from error


def owned(actor, identifier):
    item = Request.objects.filter(owner=actor, pk=identifier).first()
    if not item:
        raise CapacityError("not_found", 404)
    return item


@api_view(["POST"])
@for_role(CUSTOMER)
@transaction.atomic
def drafts(request):
    enabled()
    data = validate(Draft(data=request.data), request.data)
    operation = key(request)
    document = data.pop("document", None)
    if document and not Version.objects.filter(pk=document, document__owner=request.user).exists():
        raise CapacityError("not_found", 404)
    method = data.pop("method")
    if "declaredDeadline" in data:
        data["declaredDeadline"] = data["declaredDeadline"].isoformat()
    item, created = Request.objects.get_or_create(owner=request.user, operation=operation,
                        defaults={"details":data, "method":method, "document_id":document})
    if (item.details, item.method, item.document_id) != (data, method, document):
        raise CapacityError("idempotency_conflict")
    return Response({"id":str(item.pk)}, status=201 if created else 200, headers=PRIVATE)


def round_data(item, point):
    if item is None:
        return None
    state = "expired" if item.state == "open" and point >= item.deadline else item.state
    return {"id":str(item.pk), "state":state, "deadline":item.deadline, "number":item.number,
            "stage":item.stage, "amount":str(item.amount) if item.amount is not None else None}


@api_view(["GET"])
@for_role(CUSTOMER, LAWYER)
def detail(request, identifier):
    enabled()
    item = Request.objects.filter(pk=identifier).first()
    if not item:
        raise CapacityError("not_found", 404)
    current = item.rounds.order_by("-number").first()
    point = now()
    data = {"id":str(item.pk), "round":round_data(current, point)}
    if item.owner_id == request.user.pk and request.user.role == CUSTOMER:
        data.update(item.details, method=item.method, submitted=bool(item.submitted_at),
                    customerName=item.owner.get_full_name(), document=str(item.document_id) if item.document_id else None)
    elif request.user.role == LAWYER and current and (candidate := service.eligible(request.user.pk, point)):
        selected = current.lawyer_id == request.user.pk and current.state in ("selected", "reviewing")
        invited = current.state == "open" and point < current.deadline and (
            current.lawyer_id == request.user.pk or (item.method == "public" and service.matches(
                candidate, item, item.filters, point)))
        if not (selected or invited):
            raise CapacityError("not_found", 404)
        for field in ("subject", "caseType", "caseStage", "province", "district", "scope"):
            data[field] = item.details[field]
        data["hasDeclaredDeadline"] = "declaredDeadline" in item.details
        if selected:
            data.update(customerName=item.owner.get_full_name(), opposingParty=item.details.get("opposingParty"))
    else:
        raise CapacityError("not_found", 404)
    return Response(data, headers=PRIVATE)


@api_view(["POST"])
@for_role(CUSTOMER)
def directory(request, identifier):
    enabled()
    item = owned(request.user, identifier)
    filters = validate(Filters(data=request.data), request.data)
    return Response({"lawyers":service.directory(item, filters, now()), "filters":[
        {"id":name, "disabled":bool((name == "lowest" and filters.get("highest"))
                                  or (name == "highest" and filters.get("lowest")))}
        for name in service.FILTERS]}, headers=PRIVATE)


@api_view(["GET"])
@for_role(CUSTOMER)
def pricing(request, identifier):
    enabled()
    item = owned(request.user, identifier)
    if item.method != "public":
        raise CapacityError("not_found", 404)
    config = policy()
    snapshot = item.pricing or {**quote(item.details["scope"]), "policy":config}
    return Response({"version":snapshot["version"], "scope":item.details["scope"], "amounts":[
        stage_amount(snapshot, i) for i in range(snapshot["policy"]["steps"] + 1)
    ]}, headers=PRIVATE)


@api_view(["POST"])
@for_role(CUSTOMER, LAWYER)
def commands(request, identifier):
    enabled()
    payload = request.data
    if not isinstance(payload, dict) or not isinstance(payload.get("action"), str):
        raise CapacityError("invalid_input", 400)
    action = payload["action"]
    optional = {"dispatch":{"lawyer", "filters", "amount", "tariffVersion"}}
    required = {"accept":{"round"}, "reject":{"round"}, "cancel":{"round"},
                "conflict":{"round", "decision"}, "authorize":{"amount"}}
    if action not in {*optional, *required, "submit", "revoke"}:
        raise CapacityError("invalid_input", 400)
    fields = set(payload) - {"action"}
    if not required.get(action, set()) <= fields <= required.get(action, set()) | optional.get(action, set()):
        raise CapacityError("invalid_input", 400)
    data = dict(payload)
    try:
        for name in fields & {"lawyer", "round"}:
            data[name] = str(serializers.UUIDField().run_validation(data[name]))
    except serializers.ValidationError as error:
        raise CapacityError("invalid_input", 400) from error
    if "filters" in fields:
        data["filters"] = validate(Filters(data=data["filters"]), data["filters"])
    if "amount" in fields:
        parse_amount(data["amount"])
    if "tariffVersion" in fields and (not isinstance(data["tariffVersion"], str) or len(data["tariffVersion"]) > 64):
        raise CapacityError("invalid_input", 400)
    if action == "conflict" and data["decision"] not in ("clear", "conflict", "insufficient"):
        raise CapacityError("invalid_input", 400)
    return Response(service.command(request.user, identifier, key(request), data), headers=PRIVATE)


@api_view(["POST"])
@for_role(LAWYER)
@transaction.atomic
def presence(request):
    enabled()
    policy()
    data = request.data
    if (not isinstance(data, dict) or set(data) != {"services"} or not isinstance(data["services"], list)
            or len(data["services"]) > len(SERVICES) or any(entry not in SERVICES for entry in data["services"])):
        raise CapacityError("invalid_input", 400)
    if not service.eligible(request.user.pk, now(), lock=True):
        raise CapacityError("lawyer_unavailable")
    if not request.session.session_key:
        raise CapacityError("not_found", 404)
    Presence.objects.update_or_create(session_key=request.session.session_key,
        defaults={"lawyer":request.user, "services":sorted(set(data["services"])), "seen_at":now()})
    return Response({"services": {name:"ONLINE" if name in data["services"] else "OFFLINE"
                                  for name in SERVICES}}, headers=PRIVATE)


@api_view(["GET"])
@for_role(LAWYER)
def opportunities(request):
    from .models import Round

    enabled()
    point = now()
    candidate = service.eligible(request.user.pk, point)
    if not candidate:
        raise CapacityError("lawyer_unavailable")
    from django.core import signing
    from django.utils.dateparse import parse_datetime

    try:
        limit = int(request.query_params.get("limit", "25"))
        if not 1 <= limit <= 100:
            raise ValueError
        cursor = request.query_params.get("cursor")
        if cursor:
            if len(cursor) > 512:
                raise ValueError
            owner, deadline, identifier = signing.loads(cursor, salt="representation-opportunities")
            if owner != str(request.user.pk):
                raise ValueError
            deadline = parse_datetime(deadline)
    except (ValueError, signing.BadSignature) as error:
        raise CapacityError("invalid_cursor", 400) from error

    profile = settings.REPRESENTATION_SYNTHETIC_PROFILES.get(str(candidate.user_id), {})
    public = Q(request__method="public", lawyer__isnull=True)
    for name, allowed in (
        ("blue", service.badge_eligible(candidate)),
        ("online", service.online(candidate.user_id, "representation", point)),
        ("in_person", profile.get("in_person") is True),
    ):
        if not allowed:
            public &= ~Q(request__filters__contains={name: True})
    for name in ("province", "district"):
        geography = Q(request__details__province=profile.get("province"))
        if name == "district":
            geography &= Q(request__details__district=profile.get("district"))
        public &= ~Q(request__filters__contains={name: True}) | geography
    public &= ~Q(request__filters__has_key="gender") | Q(request__filters__gender=profile.get("gender"))
    rows = Round.objects.filter(state="open", deadline__gt=point, request__submitted_at__isnull=False).filter(
        public | Q(request__method="direct", lawyer=request.user),
    )
    if cursor:
        rows = rows.filter(Q(deadline__gt=deadline) | Q(deadline=deadline, pk__gt=identifier))
    page = list(rows.order_by("deadline", "pk")[:limit+1])
    next_cursor = None
    if len(page) > limit:
        page.pop()
        last = page[-1]
        next_cursor = signing.dumps(
            [str(request.user.pk), last.deadline.isoformat(), str(last.pk)], salt="representation-opportunities",
        )
    return Response({"requests":[
        {"id":str(row.request_id), "round":round_data(row, point)} for row in page
    ], "nextCursor":next_cursor}, headers=PRIVATE)
