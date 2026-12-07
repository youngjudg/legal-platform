import json
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import jdatetime
from django.conf import settings
from django.utils import timezone

POLICY_PATH = Path(__file__).with_name("policy.json")
POLICY_VERSION = "B1.3.1-v1"


def tehran_today():
    return timezone.localdate(timezone=ZoneInfo("Asia/Tehran"))


def settings_for_badge():
    try:
        version = json.loads(POLICY_PATH.read_text())["blueTick"]
        policy = getattr(settings, "B13_BLUE_TICK_POLICY", version)
        if (type(policy["minimumExperienceYears"]) is int and policy["minimumExperienceYears"] >= 5
                and type(policy["maximumInternshipMonths"]) is int and 0 <= policy["maximumInternshipMonths"] <= 18
                and type(policy["minimumCaseCount"]) is int and policy["minimumCaseCount"] >= 150
                and policy["acceptedDegrees"] == ["master", "doctorate"] and policy["automaticAward"] is False):
            return policy
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return None


def service_eligible(item, today=None):
    today = today or tehran_today()
    return (item.status == "approved" and item.license_status == "active"
            and item.first_issue <= today <= item.expires)


def persian_months(start, end):
    first, last = (jdatetime.date.fromgregorian(date=day) for day in (start, end))
    following = jdatetime.date.fromgregorian(date=end + timedelta(days=1))
    months = (last.year - first.year) * 12 + last.month - first.month
    return max(0, months - int(last.day < first.day and following.month == last.month))


def active_months(item, start, end):
    intervals = sorted(
        (max(start, period.start), min(end, period.end or end))
        for period in item.inactive_periods.all()
    )
    inactive = timedelta()
    through = start
    for lower, upper in intervals:
        if upper > max(lower, through):
            inactive += upper - max(lower, through)
            through = upper
    return persian_months(start, end - inactive)


def declared_experience(item):
    return {
        "firstIssue": item.first_issue.isoformat() if item.first_issue else None,
        "hasInternship": item.form.get("has_internship"),
        "internshipStart": item.internship_start.isoformat() if item.internship_start else None,
        "internshipEnd": item.internship_end.isoformat() if item.internship_end else None,
        "inactivePeriods": [
            {"start": start.isoformat(), "end": end.isoformat() if end else None}
            for start, end in item.inactive_periods.order_by("start", "end", "pk").values_list("start", "end")
        ],
    }


def complete_experience(item):
    has_internship = item.form.get("has_internship")
    if type(has_internship) is not bool or not item.first_issue:
        return False
    if has_internship:
        if not (item.internship_start and item.internship_end
                and item.internship_start < item.internship_end <= item.first_issue):
            return False
    elif item.internship_start or item.internship_end:
        return False
    return not any(period.end and period.end < period.start for period in item.inactive_periods.all())


def verified_experience(item):
    event = item.events.filter(action="verify_experience", policy_version=POLICY_VERSION).order_by("-pk").first()
    if event and complete_experience(item) and event.experience_snapshot == declared_experience(item):
        return event
    return None


def badge_eligible(item, today=None):
    today = today or tehran_today()
    policy = settings_for_badge()
    if (policy is None or not service_eligible(item, today) or item.cases < policy["minimumCaseCount"]
            or not item.disciplinary_clear or item.degree not in policy["acceptedDegrees"]
            or verified_experience(item) is None):
        return False
    internship = 0
    if item.internship_start:
        internship = min(active_months(item, item.internship_start, item.internship_end),
                         policy["maximumInternshipMonths"])
    return active_months(item, item.first_issue, today) + internship >= policy["minimumExperienceYears"] * 12
