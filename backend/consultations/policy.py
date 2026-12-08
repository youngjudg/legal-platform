"""Backend constants implementing the approved consultation policy."""
from datetime import timedelta

SESSION_DURATION = timedelta(minutes=30)
EXTENSION_LENGTHS = (15, 30)
EXTENSION_POLICY_KEYS = {
    "before_end", "after_end", "lawyer_response", "payment", "max_restart", "max_reapprovals",
}


def extension_policy():
    from django.conf import settings

    from scheduling.capacity import CapacityError

    values = getattr(settings, "CONSULTATION_EXTENSION_POLICY", None)
    if (type(values) is not dict or values.keys() != EXTENSION_POLICY_KEYS
            or any(type(value) is not int or not 1 <= value <= 1440 for value in values.values())
            or values["max_reapprovals"] != 1):
        raise CapacityError("extension_policy_unconfigured", 503)
    return {key: timedelta(minutes=value) for key, value in values.items() if key != "max_reapprovals"}
