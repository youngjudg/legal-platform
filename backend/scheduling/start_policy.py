from datetime import timedelta

from django.conf import settings


def start_grace(mode):
    values = getattr(settings, "CONSULTATION_START_GRACE_MINUTES", None)
    if (not isinstance(values, dict) or set(values) != {"immediate", "scheduled"}
            or any(type(value) is not int or not 1 <= value <= 2147483647
                   for value in values.values())):
        return None
    return timedelta(minutes=values[mode]) if mode in values else None
