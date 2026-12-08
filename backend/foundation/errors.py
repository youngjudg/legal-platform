import logging
from uuid import uuid4

from django.db import OperationalError
from django.http import JsonResponse
from rest_framework.views import exception_handler

from .logging import correlation_id

logger = logging.getLogger(__name__)
TRANSIENT_CODES = {
    "40P01": "database_deadlock",
    "40001": "database_serialization_failure",
    "55P03": "database_lock_unavailable",
}
API_ERRORS = {
    400: "invalid_input", 401: "authentication_required", 403: "forbidden",
    404: "not_found", 405: "method_not_allowed", 406: "not_acceptable",
    415: "unsupported_media_type", 429: "too_many_requests",
}


def csrf_failure(request, reason=""):
    return JsonResponse({"code": "csrf_rejected"}, status=403)


def api_error(error, context):
    response = exception_handler(error, context)
    if response is not None:
        response.data = {"code": API_ERRORS.get(response.status_code, "request_rejected")}
    return response


def error_response(code, status):
    return JsonResponse({"code": code, "correlationId": correlation_id.get() or uuid4().hex},
                        status=status)


def database_failure_code(exception):
    if not isinstance(exception, OperationalError):
        return None
    state = getattr(exception.__cause__, "sqlstate", None)
    if state and state.startswith("08"):
        return "database_unavailable"
    return TRANSIENT_CODES.get(state)


def server_error(request):
    logger.error("Request failed", extra={"event_code": "request_failed"})
    return error_response("internal_error", 500)


class CorrelationMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        identifier = uuid4().hex
        token = correlation_id.set(identifier)
        try:
            response = self.get_response(request)
            response["X-Correlation-ID"] = identifier
            return response
        finally:
            correlation_id.reset(token)

    def process_exception(self, request, exception):
        event = database_failure_code(exception)
        if event is None:
            return None
        logger.error("Transient database failure", extra={"event_code": event})
        return error_response("temporarily_unavailable", 503)
