"""Backend constants implementing the approved consultation policy."""
from datetime import timedelta

SESSION_DURATION = timedelta(minutes=30)
EXTENSION_LENGTHS = (15, 30)
WAITING_REVIEW_WINDOW = timedelta(minutes=60)
LAWYER_RESPONSE = timedelta(seconds=60)
EXTENSION_PAYMENT_WINDOW = timedelta(seconds=300)


def extension_request_window():
    from django.conf import settings

    minutes = getattr(settings, "CONSULTATION_EXTENSION_REQUEST_MINUTES", None)
    if type(minutes) is not int or minutes <= 0:
        return None
    try:
        return timedelta(minutes=minutes)
    except OverflowError:
        return None
