import secrets
from datetime import timedelta

from django.contrib.auth import authenticate, login
from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.utils import timezone
from rest_framework import serializers
from rest_framework.authentication import SessionAuthentication
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .models import DemoChallenge, User


class DemoAccountInput(serializers.Serializer):
    username = serializers.RegexField(r"^test-[a-z0-9-]+$", max_length=80)
    password = serializers.CharField(min_length=12, max_length=128, trim_whitespace=False, write_only=True)


class VerifyInput(serializers.Serializer):
    challenge = serializers.UUIDField()
    code = serializers.RegexField(r"^[0-9]{6}$")


@api_view(["POST"])
def issue_challenge(request):
    SessionAuthentication().enforce_csrf(request)
    form = DemoAccountInput(data=request.data)
    if not form.is_valid() or set(request.data) != {"username", "password"}:
        return Response({"code": "invalid_input"}, status=400)
    user = authenticate(request, **form.validated_data)
    if user is None or user.role not in (User.Role.CUSTOMER, User.Role.LAWYER):
        return Response({"code": "invalid_credentials"}, status=401)
    with transaction.atomic():
        User.objects.select_for_update().get(pk=user.pk)
        previous = DemoChallenge.objects.filter(user=user).first()
        if previous and previous.expires_at > timezone.now():
            return Response({"code": "challenge_already_issued"}, status=429)
        if previous:
            previous.delete()
        code = f"{secrets.randbelow(1_000_000):06d}"
        item = DemoChallenge.objects.create(user=user, digest=make_password(code),
                                            expires_at=timezone.now() + timedelta(minutes=5))
    # This is the local transport simulator. No message is sent.
    return Response({"challenge": str(item.pk), "simulatedCode": code}, status=201,
                    headers={"Cache-Control": "no-store"})


@api_view(["POST"])
def verify_challenge(request):
    SessionAuthentication().enforce_csrf(request)
    form = VerifyInput(data=request.data)
    if not form.is_valid() or set(request.data) != {"challenge", "code"}:
        return Response({"code": "invalid_input"}, status=400)
    with transaction.atomic():
        item = DemoChallenge.objects.select_for_update().filter(pk=form.validated_data["challenge"]).first()
        if (item is None or item.consumed or not item.attempts_left
                or item.expires_at <= timezone.now() or not item.user.is_active
                or item.user.role not in (User.Role.CUSTOMER, User.Role.LAWYER)):
            return Response({"code": "challenge_rejected"}, status=400)
        item.attempts_left -= 1
        item.consumed = check_password(form.validated_data["code"], item.digest)
        item.save(update_fields=["attempts_left", "consumed"])
        if not item.consumed:
            return Response({"code": "challenge_rejected"}, status=400)
        login(request, item.user, backend="django.contrib.auth.backends.ModelBackend")
    return Response({"status": "signed_in"})
