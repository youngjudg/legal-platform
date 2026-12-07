import json

from django.contrib.auth import authenticate, login, logout
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.http import require_http_methods


@require_http_methods(["GET", "POST", "DELETE"])
def session(request):
    if request.method == "GET":
        return JsonResponse({"csrfToken": get_token(request), "authenticated": request.user.is_authenticated})
    if request.method == "DELETE":
        logout(request)
        return JsonResponse({"status": "signed_out"})
    try:
        payload = json.loads(request.body)
        if set(payload) != {"username", "password"} or not all(isinstance(v, str) for v in payload.values()):
            return JsonResponse({"code": "invalid_input"}, status=400)
    except (ValueError, TypeError, AttributeError):
        return JsonResponse({"code": "invalid_input"}, status=400)
    user = authenticate(request, **payload)
    if user is None:
        return JsonResponse({"code": "invalid_credentials"}, status=401)
    login(request, user)
    return JsonResponse({"role": user.role, "csrfToken": get_token(request)})
