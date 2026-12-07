"""Backend constants implementing the approved consultation policy."""
from datetime import timedelta

SESSION_DURATION = timedelta(minutes=30)
EXTENSION_LENGTHS = (15, 30)
EXTENSION_WINDOW = timedelta(minutes=60)
LAWYER_RESPONSE = timedelta(seconds=60)
EXTENSION_PAYMENT_WINDOW = timedelta(seconds=300)
