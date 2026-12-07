from django.http import JsonResponse
from rest_framework.views import exception_handler


def csrf_failure(request, reason=""):
    return JsonResponse({"code": "csrf_rejected"}, status=403)


def api_error(error, context):
    response = exception_handler(error, context)
    if response is not None:
        response.data = {"code": "request_rejected"}
    return response
