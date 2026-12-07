"""Synthetic qualification data shared by the test suites."""
from datetime import timedelta

from .models import Application
from .policy import tehran_today


def qualified_lawyer(user, **overrides):
    today = tehran_today()
    values = {"user":user, "number":"TEST-" + user.pk.hex[:20], "authority":"bar",
              "branch":"TEST-Branch", "first_issue":today - timedelta(days=2200),
              "expires":today + timedelta(days=60), "degree":"master",
              "cases":150, "disciplinary_clear":True, "status":"approved", "license_status":"active"}
    if "form" not in overrides:
        values["form"] = {"has_internship": bool(overrides.get("internship_start"))}
    return Application.objects.create(**(values | overrides))
