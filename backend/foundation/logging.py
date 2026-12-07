"""Restrict application log output at the handler boundary."""
import json
import logging
from contextvars import ContextVar
from uuid import uuid4

correlation_id = ContextVar("correlation_id", default=None)
EVENTS = {
    "request_failed", "database_unavailable", "database_deadlock",
    "database_serialization_failure", "database_lock_unavailable",
}


class SafeFormatter(logging.Formatter):
    def format(self, record):
        event = getattr(record, "event_code", None)
        if not isinstance(event, str) or event not in EVENTS:
            event = "framework_event"
        return json.dumps({
            "event": event,
            "severity": record.levelno,
            "correlationId": correlation_id.get() or uuid4().hex,
        })
