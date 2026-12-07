import json
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import jdatetime
from django.conf import settings
from django.utils import timezone

POLICY_PATH = Path(__file__).with_name("policy.json")
POLICY_VERSION = "B1.3-v1"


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


def badge_eligible(item, today=None):
    today = today or tehran_today()
    policy = settings_for_badge()
    if (policy is None or not service_eligible(item, today) or item.cases < policy["minimumCaseCount"]
            or not item.disciplinary_clear or item.degree not in policy["acceptedDegrees"]):
        return False
    if bool(item.internship_start) != bool(item.internship_end):
        return False
    internship = 0
    if item.internship_start:
        if not item.internship_start < item.internship_end <= item.first_issue:
            return False
        internship = min(active_months(item, item.internship_start, item.internship_end),
                         policy["maximumInternshipMonths"])
    return active_months(item, item.first_issue, today) + internship >= policy["minimumExperienceYears"] * 12
