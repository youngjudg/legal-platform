import io
import logging
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

from django.db import OperationalError
from django.test import TestCase
from django.utils.log import configure_logging

from identity.models import User

from .models import Reservation


MARKERS = {
    key: "SYNTHETIC_PROTECTED_" + key
    for key in ("PASSWORD", "TOKEN", "SESSION", "NATIONAL_ID", "PHONE",
                "CASE", "COURT_DOCUMENT", "PAYMENT", "EXCEPTION", "NESTED")
}


class SafeLoggingTests(TestCase):
    def test_application_outputs_omit_sensitive_fields_and_nested_exception(self):
        user = User.objects.create_user(username="synthetic_owner", role=User.Role.CUSTOMER)
        self.client.force_login(user)

        def fail(*args, **kwargs):
            try:
                raise ValueError(MARKERS["NESTED"])
            except ValueError as cause:
                raise OperationalError(MARKERS["EXCEPTION"] + str(MARKERS)) from cause

        stream = io.StringIO()
        from django.conf import settings
        self.client.raise_request_exception = False
        try:
            with redirect_stderr(stream), redirect_stdout(stream):
                configure_logging(settings.LOGGING_CONFIG, settings.LOGGING)
                fallback_logger = logging.getLogger("django.request")
                fallback = logging.StreamHandler(stream)
                if not settings.LOGGING:
                    fallback_logger.addHandler(fallback)
                try:
                    with patch.object(Reservation.objects, "filter", side_effect=fail):
                        response = self.client.get(
                            "/api/v1/reservations/00000000-0000-0000-0000-000000000001/",
                            MARKERS, HTTP_AUTHORIZATION=MARKERS["TOKEN"],
                        )
                finally:
                    fallback_logger.removeHandler(fallback)
        finally:
            configure_logging(settings.LOGGING_CONFIG, settings.LOGGING)
        self.assertEqual(response.status_code, 500)
        public = response.content.decode() + str(response.headers)
        self.assertFalse(any(value in public for value in MARKERS.values()))
        self.assertFalse(any(value in stream.getvalue() for value in MARKERS.values()),
                         "Application log leaked a synthetic marker")
        self.assertIn("request_failed", stream.getvalue())
        self.assertIn(response.json()["correlationId"], stream.getvalue())
