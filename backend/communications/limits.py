from django.conf import settings
from django.db import connection

from scheduling.capacity import CapacityError

BOUNDS = {
    "MESSAGING_MAX_CHARS": 16384,
    "MESSAGING_SEND_PER_MINUTE": 120,
    "MESSAGING_ACCOUNT_SEND_PER_MINUTE": 600,
    "MESSAGING_MAX_REQUEST_BYTES": 262144,
    "MESSAGING_PAGE_SIZE": 50,
}


def limit(name):
    value = getattr(settings, name, None)
    if type(value) is not int or not 1 <= value <= BOUNDS[name]:
        raise CapacityError("messaging_policy_unconfigured", 503)
    return value


def account_lock(actor_id):
    with connection.cursor() as cursor:
        cursor.execute("SELECT pg_advisory_xact_lock(18002, hashtext(%s))", [str(actor_id)])
