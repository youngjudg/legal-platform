from rest_framework import serializers

from identity.demo import DemoAccountInput

from .policy import tehran_today


class Enrollment(DemoAccountInput):
    name = serializers.RegexField(r"^TEST-[a-zA-Z0-9 -]+$", max_length=80)
    national_code = serializers.RegexField(r"^0000000000$")
    phone = serializers.RegexField(r"^09000000000$")


class LawyerEnrollment(Enrollment):
    number = serializers.RegexField(r"^TEST-[a-zA-Z0-9-]+$", max_length=30)
    authority = serializers.ChoiceField(["bar", "judiciary"])
    branch = serializers.CharField(max_length=60)
    province = serializers.CharField(max_length=60)
    city = serializers.CharField(max_length=60)
    has_internship = serializers.BooleanField()
    internship_start = serializers.DateField(required=False)
    internship_end = serializers.DateField(required=False)
    never_renewed = serializers.BooleanField()
    first_issue = serializers.DateField()
    renewed = serializers.DateField(required=False)
    expires = serializers.DateField()
    degree = serializers.ChoiceField(["bachelor", "master", "doctorate"])
    university = serializers.CharField(max_length=120)
    study_field = serializers.CharField(max_length=120)
    cases = serializers.IntegerField(min_value=0)
    disciplinary_clear = serializers.BooleanField()
    specialties = serializers.ListField(child=serializers.CharField(max_length=80), min_length=1, max_length=30)
    resume = serializers.CharField(max_length=500, allow_blank=True)
    activity_area = serializers.ChoiceField(["license", "province", "country"])
    services = serializers.ListField(child=serializers.ChoiceField(
        ["representation", "consultation", "petition", "complaint", "brief", "notice"]
    ), min_length=1, max_length=6)
    simulated_documents = serializers.ListField(child=serializers.ChoiceField(
        ["license", "identity", "degree", "video"]
    ), max_length=4)
    iban = serializers.ChoiceField(["IR000000000000000000000000"])
    confirm_information = serializers.BooleanField()
    accept_membership = serializers.BooleanField()
    accept_rules = serializers.BooleanField()

    def validate(self, data):
        today = tehran_today()
        start = data.get("internship_start")
        end = data.get("internship_end")
        renewed = data.get("renewed")
        has_dates = bool(start and end)
        if (bool(start) != bool(end) or data["has_internship"] != has_dates
                or (has_dates and not start < end <= data["first_issue"])
                or data["never_renewed"] == bool(renewed)
                or data["first_issue"] > today or data["expires"] < today
                or (renewed and not data["first_issue"] <= renewed <= today)
                or not all(data[key] for key in ("confirm_information", "accept_membership", "accept_rules"))):
            raise serializers.ValidationError("Invalid application")
        return data


class Renewal(serializers.Serializer):
    renewed = serializers.DateField()
    expires = serializers.DateField()


class Decision(serializers.Serializer):
    action = serializers.ChoiceField(["approve", "reject", "suspend", "revoke", "restore",
                                      "approve_renewal", "reject_renewal", "approve_badge", "remove_badge", "verify_experience"])
    reason = serializers.ChoiceField(["verified", "insufficient_evidence", "status_change", "policy_ineligible"])


class Declaration(serializers.Serializer):
    action = serializers.ChoiceField(["suspend", "revoke"])
