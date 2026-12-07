from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import UUID

from django.test import SimpleTestCase
from psycopg.types.range import Range

from foundation.errors import csrf_failure

from .views import BookingInput, projection


class ContractTests(SimpleTestCase):
    def test_booking_input_rejects_malformed_identifiers_and_times(self):
        serializer = BookingInput(data={"lawyer": "synthetic-invalid", "start": "tomorrow", "end": ""})
        self.assertFalse(serializer.is_valid())
        self.assertEqual(set(serializer.errors), {"lawyer", "start", "end"})

    def test_projection_uses_tehran_without_changing_the_instant(self):
        start = datetime(2027, 1, 5, 6, 0, tzinfo=timezone.utc)
        end = datetime(2027, 1, 5, 7, 0, tzinfo=timezone.utc)
        item = SimpleNamespace(pk=UUID(int=1), slot=Range(start, end, "[)"), note="synthetic", mode="unknown")
        result = projection(item)
        self.assertEqual(result["start"], "2027-01-05T09:30:00+03:30")
        self.assertEqual(datetime.fromisoformat(result["end"]), end)

    def test_csrf_error_omits_diagnostic_input(self):
        response = csrf_failure(None, "SYNTHETIC_PRIVATE_MARKER")
        self.assertEqual(response.status_code, 403)
        self.assertJSONEqual(response.content, {"code": "csrf_rejected"})
