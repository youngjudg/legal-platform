from datetime import timedelta

from django.db import IntegrityError, transaction
from django.http import HttpResponseForbidden
from django.shortcuts import render
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view
from rest_framework.response import Response

from identity.models import User

from .forms import Decision, Declaration, Enrollment, LawyerEnrollment, Renewal
from .models import Application, InactivePeriod, ReviewEvent
from .policy import (POLICY_VERSION, badge_eligible, complete_experience, declared_experience,
                     service_eligible, tehran_today, verified_experience)


def denied(request):
    if not request.user.is_authenticated:
        return Response({"code": "authentication_required"}, status=401)
    return Response({"code": "forbidden"}, status=403)


def can_review(user):
    return (user.is_authenticated and user.role == User.Role.MANAGEMENT
            and user.has_perm("qualification.review_qualification"))


def audit(item, actor, action, reason, experience_snapshot=None):
    ReviewEvent.objects.create(application=item, actor=actor, action=action,
                               reason=reason, policy_version=POLICY_VERSION,
                               experience_snapshot=experience_snapshot)


def projection(item):
    today = tehran_today()
    qualified = service_eligible(item, today)
    badge = badge_eligible(item, today)
    license_status = ("expired" if item.license_status == "active" and item.expires < today
                      else item.license_status)
    return {"id": str(item.pk), "applicationStatus": item.status, "licenseStatus": license_status,
            "licenseValid": license_status == "active",
            "expires": item.expires.isoformat(), "serviceEligible": qualified,
            "restrictedAccess": ["professional_assistant", "financial_history"] if not qualified else [],
            "badgeEligible": badge,
            "blueTick": item.badge_approved and badge}


def enroll(request, lawyer):
    SessionAuthentication().enforce_csrf(request)
    form = (LawyerEnrollment if lawyer else Enrollment)(data=request.data)
    if not form.is_valid() or set(request.data) - form.fields.keys():
        return Response({"code": "invalid_input"}, status=400)
    data = dict(form.validated_data)
    try:
        with transaction.atomic():
            account = User.objects.create_user(username=data.pop("username"), password=data.pop("password"),
                                               first_name=data.get("name"),
                                               role=User.Role.LAWYER if lawyer else User.Role.CUSTOMER)
            if lawyer:
                fields = ("number", "authority", "branch", "first_issue", "expires", "renewed",
                          "internship_start", "internship_end", "degree", "cases", "disciplinary_clear")
                license_data = {key: data.pop(key) for key in fields if key in data}
                item = Application.objects.create(user=account, form=data, **license_data)
                audit(item, account, "registration_inquiry_requested", "synthetic_only")
    except IntegrityError as error:
        constraint = getattr(getattr(error.__cause__, "diag", None), "constraint_name", None)
        if constraint not in {"identity_user_username_key", "unique_professional_license"}:
            raise
        return Response({"code": "enrollment_conflict"}, status=409)
    return Response({"id": str(account.pk), "role": account.role}, status=201)


@api_view(["POST"])
def customers(request):
    return enroll(request, lawyer=False)


@api_view(["POST"])
def lawyers(request):
    return enroll(request, lawyer=True)


@api_view(["GET"])
def own_account(request):
    if not request.user.is_authenticated:
        return denied(request)
    item = Application.objects.filter(user=request.user).first()
    return Response({"id": str(request.user.pk), "role": request.user.role,
                     "qualification": projection(item) if item else None})


@api_view(["GET"])
def review_queue(request):
    if not can_review(request.user):
        return denied(request)
    return Response([projection(item) for item in Application.objects.order_by("pk")[:100]])


def review_panel(request):
    if not can_review(request.user):
        return HttpResponseForbidden()
    return render(request, "qualification/review.django", {
        "applications": [projection(item) for item in Application.objects.order_by("pk")[:100]],
    })


def deactivate(item, action):
    item.license_status = "suspended" if action == "suspend" else "revoked"
    item.badge_approved = False
    if not item.inactive_periods.filter(end__isnull=True).exists():
        InactivePeriod.objects.create(application=item, start=tehran_today())


def apply_decision(item, action):
    if action in ("suspend", "revoke") and item.license_status != "revoked":
        deactivate(item, action)
    elif action == "approve" and item.status == "pending" and item.license_status == "pending":
        if item.expires < tehran_today():
            return False
        item.status, item.license_status = "approved", "active"
    elif action == "reject" and item.status == "pending":
        item.status = "rejected"
    elif action == "restore" and item.license_status == "suspended" and item.expires >= tehran_today():
        item.license_status = "active"
        item.inactive_periods.filter(end__isnull=True).update(end=tehran_today())
    elif action in ("approve_renewal", "reject_renewal") and item.proposed_expiry:
        if action == "approve_renewal":
            if item.license_status != "active" or item.proposed_expiry < tehran_today():
                return False
            today = tehran_today()
            if item.expires < today:
                start = item.expires + timedelta(days=1)
                if start < today:
                    InactivePeriod.objects.create(application=item, start=start, end=today)
                item.badge_approved = False
            item.expires, item.renewed = item.proposed_expiry, item.proposed_renewal
        item.proposed_expiry = item.proposed_renewal = None
    elif action == "approve_badge" and badge_eligible(item):
        item.badge_approved = True
    elif action == "remove_badge":
        item.badge_approved = False
    else:
        return False
    return True


@api_view(["GET", "POST"])
def review_item(request, application_id):
    if not can_review(request.user):
        return denied(request)
    if request.method == "GET":
        item = Application.objects.filter(pk=application_id).first()
        if item is None:
            return Response({"code": "not_found"}, status=404)
        verification = verified_experience(item)
        return Response({**projection(item), "declaredExperience": declared_experience(item),
                         "verifiedExperience": verification.experience_snapshot if verification else None,
                         "licenseNumber": item.number, "authority": item.authority,
                         "branch": item.branch, "firstIssue": item.first_issue, "degree": item.degree,
                         "cases": item.cases, "disciplinaryClear": item.disciplinary_clear,
                         "pendingExpiry": item.proposed_expiry,
                         "history": list(item.events.values("action", "reason", "at", "actor_id", "policy_version"))})
    form = Decision(data=request.data)
    if not form.is_valid() or set(request.data) != {"action", "reason"}:
        return Response({"code": "invalid_input"}, status=400)
    with transaction.atomic():
        item = Application.objects.select_for_update().filter(pk=application_id).first()
        if item is None:
            return Response({"code": "not_found"}, status=404)
        action = form.validated_data["action"]
        reason = form.validated_data["reason"]
        if action == "verify_experience":
            if reason != "verified" or item.status != "approved" or not complete_experience(item):
                return Response({"code": "decision_conflict"}, status=409)
            if verified_experience(item) is None:
                item.badge_approved = False
                item.save(update_fields=["badge_approved"])
            audit(item, request.user, action, reason, declared_experience(item))
        else:
            if not apply_decision(item, action):
                return Response({"code": "decision_conflict"}, status=409)
            item.save()
            audit(item, request.user, action, reason)
    return Response(projection(item))


@api_view(["POST"])
def renewal(request):
    if not request.user.is_authenticated or request.user.role != User.Role.LAWYER:
        return denied(request)
    form = Renewal(data=request.data)
    if not form.is_valid() or set(request.data) != {"renewed", "expires"}:
        return Response({"code": "invalid_input"}, status=400)
    data = form.validated_data
    with transaction.atomic():
        item = Application.objects.select_for_update().filter(user=request.user).first()
        if item is None or item.status != "approved" or item.license_status != "active" or item.proposed_expiry:
            return Response({"code": "renewal_conflict"}, status=409)
        if (not (item.renewed or item.first_issue) <= data["renewed"] <= tehran_today()
                or data["expires"] <= max(item.expires, tehran_today())):
            return Response({"code": "invalid_input"}, status=400)
        item.proposed_expiry, item.proposed_renewal = data["expires"], data["renewed"]
        item.save(update_fields=["proposed_expiry", "proposed_renewal"])
        audit(item, request.user, "renewal_inquiry_requested", "synthetic_only")
    return Response({"status": "inquiry_pending"}, status=202)


@api_view(["POST"])
def declare_status(request):
    if not request.user.is_authenticated or request.user.role != User.Role.LAWYER:
        return denied(request)
    form = Declaration(data=request.data)
    if not form.is_valid() or set(request.data) != {"action"}:
        return Response({"code": "invalid_input"}, status=400)
    with transaction.atomic():
        item = Application.objects.select_for_update().filter(user=request.user).first()
        if item is None or item.license_status == "revoked":
            return Response({"code": "decision_conflict"}, status=409)
        action = form.validated_data["action"]
        deactivate(item, action)
        item.save(update_fields=["license_status", "badge_approved"])
        audit(item, request.user, "declared_" + action, "status_change")
    return Response(projection(item))
