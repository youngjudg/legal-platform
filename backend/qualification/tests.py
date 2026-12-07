from datetime import timedelta

from django.contrib.auth.models import Permission
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from identity.models import DemoChallenge, User

from .fixtures import qualified_lawyer
from .models import Application, ReviewEvent
from .policy import badge_eligible, settings_for_badge, tehran_today


class QualificationTests(TestCase):
    def setUp(self):
        self.today = tehran_today()
        self.manager = User.objects.create_user(username="synthetic_manager", role=User.Role.MANAGEMENT)
        self.manager.user_permissions.add(Permission.objects.get(codename="review_qualification"))
        self.lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        self.customer = User.objects.create_user(username="synthetic_customer")
        self.form = {
            "username":"test-lawyer", "password":"synthetic-only-b13", "name":"TEST-Lawyer",
            "national_code":"0000000000", "phone":"09000000000", "number":"TEST-123",
            "authority":"bar", "branch":"TEST-Branch", "province":"TEST-Province", "city":"TEST-City",
            "has_internship":False, "never_renewed":True,
            "first_issue":(self.today-timedelta(days=2200)).isoformat(),
            "expires":(self.today+timedelta(days=5)).isoformat(), "degree":"master",
            "university":"TEST-University", "study_field":"TEST-Law", "cases":150,
            "disciplinary_clear":True, "specialties":["TEST-Specialty"], "resume":"",
            "activity_area":"license", "services":["consultation"],
            "simulated_documents":["license", "identity", "degree", "video"],
            "iban":"IR000000000000000000000000",
            "accept_membership":True, "confirm_information":True, "accept_rules":True,
        }

    def acting(self, user):
        self.client.force_login(user)

    def json_post(self, path, body, **kwargs):
        return self.client.post(path, body, content_type="application/json", **kwargs)

    def decide(self, item, action):
        self.acting(self.manager)
        return self.json_post(f"/api/v1/management/qualifications/{item.pk}/",
                              {"action":action, "reason":"verified"})

    def test_registration_inquiry_and_management_roles(self):
        url = "/api/v1/demo/lawyers/"
        self.assertEqual(self.json_post(url, {**self.form, "role":"management"}).status_code, 400)
        self.assertEqual(self.json_post(url, {**self.form, "simulated_documents":["real.bin"]}).status_code, 400)
        self.assertEqual(self.json_post(url, self.form).status_code, 201)
        self.assertEqual(self.json_post(url, self.form).status_code, 409)
        item = Application.objects.get()
        self.assertEqual(item.status, "pending")
        self.assertEqual(item.events.get().action, "registration_inquiry_requested")
        self.assertEqual(item.user.role, User.Role.LAWYER)

        customer_form = {key: self.form[key] for key in ("username","password","name","national_code","phone")}
        self.assertEqual(self.json_post("/api/v1/demo/customers/", {**customer_form, "username":"test-customer"})
                         .json()["role"], "customer")

        queue = "/api/v1/management/qualifications/"
        path = queue + str(item.pk) + "/"
        unprivileged = User.objects.create_user(username="synthetic_restricted", role=User.Role.MANAGEMENT)
        for actor in (self.customer, self.lawyer, item.user, unprivileged):
            self.acting(actor)
            self.assertEqual(self.client.get(queue).status_code, 403)
            self.assertEqual(self.client.get(path).status_code, 403)
            self.assertEqual(self.json_post(path, {"action":"approve", "reason":"verified"}).status_code, 403)
        self.acting(self.lawyer)
        self.assertIsNone(self.client.get("/api/v1/account/").json()["qualification"])
        self.assertEqual(self.decide(item, "approve").status_code, 200)
        self.assertEqual(self.client.get("/management/qualification/").status_code, 200)
        event = ReviewEvent.objects.get(action="approve")
        self.assertEqual(event.actor, self.manager)
        self.assertEqual(event.reason, "verified")
        self.assertEqual(event.policy_version, "B1.3.1-v1")
        self.assertIsNotNone(event.at)
        self.assertEqual(self.decide(item, "approve").status_code, 409)
        self.acting(item.user)
        self.assertTrue(self.client.get("/api/v1/account/").json()["qualification"]["serviceEligible"])

    def test_expiry_renewal_approval_suspension_and_revocation(self):
        item = qualified_lawyer(self.lawyer, expires=self.today-timedelta(days=1), badge_approved=True)
        self.acting(self.lawyer)
        profile = "/api/v1/account/"
        apply = "/api/v1/qualification/renewal/"
        self.assertEqual(self.client.get(profile).json()["qualification"]["licenseStatus"], "expired")
        proposed = {"renewed":self.today.isoformat(), "expires":(self.today+timedelta(days=30)).isoformat()}
        self.assertEqual(self.json_post(apply, proposed).status_code, 202)
        self.assertFalse(self.client.get(profile).json()["qualification"]["serviceEligible"])
        self.assertEqual(self.json_post(apply, proposed).status_code, 409)
        self.assertEqual(self.decide(item, "approve_renewal").status_code, 200)
        self.acting(self.lawyer)
        self.assertTrue(self.client.get(profile).json()["qualification"]["serviceEligible"])
        self.assertFalse(self.client.get(profile).json()["qualification"]["blueTick"])
        self.assertEqual(self.json_post("/api/v1/qualification/declare/", {"action":"suspend"}).status_code, 200)
        view = self.client.get(profile).json()["qualification"]
        self.assertFalse(view["serviceEligible"])
        self.assertIn("financial_history", view["restrictedAccess"])
        self.assertEqual(self.decide(item, "restore").status_code, 200)
        self.assertEqual(self.decide(item, "revoke").status_code, 200)
        self.assertEqual(self.decide(item, "restore").status_code, 409)
        self.assertTrue(item.inactive_periods.filter(end__isnull=True).exists())

    def test_booking_requires_current_qualification(self):
        self.acting(self.customer)
        start = timezone.now() + timedelta(days=1)
        payload = {"lawyer":str(self.lawyer.pk), "start":start.isoformat(),
                   "end":(start+timedelta(hours=1)).isoformat()}
        url = "/api/v1/reservations/"
        self.assertEqual(self.json_post(url, payload).json()["code"], "lawyer_unavailable")
        item = qualified_lawyer(self.lawyer, expires=self.today-timedelta(days=1))
        self.assertEqual(self.json_post(url, payload).status_code, 409)
        item.expires = self.today+timedelta(days=5)
        item.save(update_fields=["expires"])
        self.assertEqual(self.json_post(url, payload).status_code, 201)
        self.assertTrue(self.decide(item, "suspend").status_code == 200)
        self.acting(self.customer)
        self.assertEqual(self.json_post(url, payload).json()["code"], "lawyer_unavailable")

    def test_badge_policy_threshold_and_explicit_approval(self):
        item = qualified_lawyer(self.lawyer)
        self.assertEqual(self.decide(item, "verify_experience").status_code, 200)
        for count, expected in ((149, False), (150, True), (151, True)):
            item.cases = count
            self.assertEqual(badge_eligible(item), expected)
        policy = settings_for_badge()
        with override_settings(B13_BLUE_TICK_POLICY={**policy, "minimumCaseCount":200}):
            self.assertFalse(badge_eligible(item))
            for count, expected in ((199, False), (200, True), (201, True)):
                item.cases = count
                self.assertEqual(badge_eligible(item), expected)
        with override_settings(B13_BLUE_TICK_POLICY={"minimumCaseCount":150}):
            self.assertFalse(badge_eligible(item))
        self.acting(self.lawyer)
        self.assertFalse(self.client.get("/api/v1/account/").json()["qualification"]["blueTick"])
        self.assertTrue(self.decide(item, "approve_badge").json()["blueTick"])

    def test_experience_uses_persian_months_and_caps_internship(self):
        from datetime import date
        item = qualified_lawyer(self.lawyer, first_issue=date(2023, 3, 21),
                               expires=date(2030, 3, 21), internship_start=date(2019, 3, 21),
                               internship_end=date(2023, 3, 21))
        self.assertEqual(self.decide(item, "verify_experience").status_code, 200)
        self.assertFalse(badge_eligible(item, date(2026, 9, 22)))
        self.assertTrue(badge_eligible(item, date(2026, 9, 23)))
        item.inactive_periods.create(start=date(2024, 3, 20), end=date(2024, 4, 20))
        self.assertEqual(self.decide(item, "verify_experience").status_code, 200)
        self.assertFalse(badge_eligible(item, date(2026, 9, 23)))

    def test_otp_simulation_expiry_limit_replay_and_csrf(self):
        User.objects.create_user(username="test-otp", password="synthetic-only-b13")
        client = Client(enforce_csrf_checks=True)
        url = "/api/v1/demo/challenges/"
        verify = url + "verify/"
        payload = {"username":"test-otp", "password":"synthetic-only-b13"}
        self.assertEqual(client.post(url, payload, content_type="application/json").status_code, 403)
        token = client.get("/api/v1/session/").json()["csrfToken"]

        def post(path, body, token=token):
            return client.post(path, body, content_type="application/json", HTTP_X_CSRFTOKEN=token)

        issued = post(url, payload)
        self.assertEqual(issued.status_code, 201)
        self.assertEqual(issued["Cache-Control"], "no-store")
        first = issued.json()
        self.assertEqual(post(url, payload).status_code, 429)
        right = {"challenge":first["challenge"], "code":first["simulatedCode"]}
        wrong = {**right, "code":"000000" if right["code"] != "000000" else "000001"}
        for _ in range(3):
            self.assertEqual(post(verify, wrong).status_code, 400)
        self.assertEqual(post(verify, right).status_code, 400)
        DemoChallenge.objects.update(expires_at=timezone.now()-timedelta(seconds=1))
        self.assertEqual(post(verify, right).status_code, 400)
        second = post(url, payload).json()
        right = {"challenge":second["challenge"], "code":second["simulatedCode"]}
        self.assertEqual(post(verify, right).status_code, 200)
        fresh = client.get("/api/v1/session/").json()
        self.assertTrue(fresh["authenticated"])
        self.assertEqual(post(verify, right, token=fresh["csrfToken"]).status_code, 400)

    def test_badge_requires_separate_review_of_current_experience(self):
        item = qualified_lawyer(self.lawyer, status="pending", license_status="pending")
        self.assertEqual(self.decide(item, "approve").status_code, 200)
        self.assertEqual(self.decide(item, "approve_badge").status_code, 409)
        item.form = {}
        item.save(update_fields=["form"])
        self.assertEqual(self.decide(item, "verify_experience").status_code, 409)
        item.form = {"has_internship": False}
        item.save(update_fields=["form"])
        self.assertEqual(self.decide(item, "verify_experience").status_code, 200)
        event = item.events.get(action="verify_experience")
        self.assertEqual(event.actor, self.manager)
        self.assertEqual(event.experience_snapshot["inactivePeriods"], [])
        self.assertEqual(event.experience_snapshot["firstIssue"], item.first_issue.isoformat())
        self.assertEqual(self.decide(item, "approve_badge").status_code, 200)
        item.inactive_periods.create(start=self.today-timedelta(days=10), end=self.today)
        self.assertEqual(self.decide(item, "approve_badge").status_code, 409)

    def test_renewals_preserve_multiple_expiry_gaps(self):
        from unittest.mock import patch

        item = qualified_lawyer(self.lawyer, expires=self.today-timedelta(days=8))
        for approval in (self.today, self.today+timedelta(days=40)):
            item.refresh_from_db()
            item.proposed_expiry = approval+timedelta(days=30)
            item.proposed_renewal = approval-timedelta(days=2)
            item.save()
            with patch("qualification.views.tehran_today", return_value=approval):
                self.assertEqual(self.decide(item, "approve_renewal").status_code, 200)
        self.assertEqual(list(item.inactive_periods.order_by("start").values_list("start", "end")), [
            (self.today-timedelta(days=7), self.today),
            (self.today+timedelta(days=31), self.today+timedelta(days=40)),
        ])
