import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, connections
from django.test import Client, TransactionTestCase, override_settings
from django.utils import timezone
from jsonschema import Draft202012Validator
from psycopg.types.range import Range

from identity.models import User
from qualification.fixtures import qualified_lawyer
from scheduling.models import Reservation, WorkWindow

from .models import Extension, Session
from .policy import SESSION_DURATION


class ConsultationTests(TransactionTestCase):
    def setUp(self):
        self.now = timezone.now()
        self.lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        self.customer = User.objects.create_user(username="synthetic_customer")
        self.other = User.objects.create_user(username="synthetic_other")
        self.qualification = qualified_lawyer(self.lawyer)
        self.prefix = "/api/v1/consultations/"

    def client_as(self, actor):
        client = Client()
        client.force_login(actor)
        return client

    def reservation(self, mode, start=None):
        start = start or self.now
        item = Reservation.objects.create(
            lawyer=self.lawyer, customer=self.customer, mode=mode,
            slot=Range(start, start+SESSION_DURATION, "[)"),
            start_before=start+timedelta(minutes=10 if mode=="immediate" else 15) if mode != "unknown" else None,
        )
        if mode != "unknown":
            WorkWindow.objects.create(
                lawyer=self.lawyer, mode=mode, slot=Range(start, start+timedelta(hours=2), "[)"),
            )
        return item

    def url(self, item, command=""):
        return f"{self.prefix}{item.pk}/{command}"

    def post(self, client, item, action, data=None, **headers):
        return client.post(self.url(item, action), data={} if data is None else data,
                           content_type="application/json", **headers)

    def test_api_cannot_treat_confirmation_or_client_input_as_payment(self):
        item = self.reservation("immediate")
        owner = self.client_as(self.customer)
        other = self.client_as(self.other)
        viewer = self.client_as(self.lawyer)
        self.assertEqual(self.post(owner, item, "start/", {"paid":True}).status_code, 400)
        self.assertEqual(self.post(owner, item, "start/").json()["code"], "payment_required")
        self.assertFalse(Session.objects.exists())
        self.assertEqual(other.get(self.url(item)).status_code, 404)
        self.assertEqual(self.post(viewer, item, "start/").status_code, 403)
        self.assertEqual(viewer.get(self.url(item)).json()["state"], "scheduled")
        self.assertEqual(self.post(owner, item, "extensions/apply/").status_code, 404)

    def test_scheduled_start_requires_time_readiness_and_current_qualification(self):
        start = self.now + timedelta(hours=1)
        item = self.reservation("scheduled", start)
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.lawyer)
        with patch("consultations.service.verified_initial_payment", return_value=True):
            self.assertEqual(self.post(owner, item, "start/").json()["code"], "session_too_early")
            with patch("consultations.service.server_now", return_value=start):
                self.assertEqual(self.post(owner, item, "start/").json()["code"], "lawyer_not_ready")
                self.assertEqual(self.post(owner, item, "ready/").status_code, 403)
                self.assertEqual(self.post(lawyer, item, "ready/").status_code, 200)
                self.qualification.license_status = "suspended"
                self.qualification.save()
                self.assertEqual(self.post(owner, item, "start/").json()["code"], "lawyer_unavailable")
                self.qualification.license_status = "active"
                self.qualification.save()
                self.assertEqual(self.post(owner, item, "start/").json()["state"], "active")

    def test_unknown_and_spent_reservations_fail_closed(self):
        owner = self.client_as(self.customer)
        item = self.reservation("unknown")
        self.assertEqual(self.post(owner, item, "start/").json()["code"], "booking_mode_unknown")
        prior = self.reservation("scheduled", self.now-timedelta(hours=1))
        self.assertEqual(self.post(owner, prior, "start/").json()["code"], "reservation_expired")

    def test_start_rechecks_real_interval_and_never_steals_another_reservation(self):
        item = self.reservation("immediate")
        Reservation.objects.create(
            lawyer=self.lawyer, customer=self.other, mode="scheduled",
            slot=Range(self.now+SESSION_DURATION, self.now+2*SESSION_DURATION, "[)"),
        )
        client = self.client_as(self.customer)
        with patch("consultations.service.verified_initial_payment", return_value=True), \
                patch("consultations.service.server_now", return_value=self.now+timedelta(seconds=1)):
            self.assertEqual(self.post(client, item, "start/").json()["code"], "capacity_conflict")
            self.assertFalse(Session.objects.exists())

    def test_duplicate_start_and_end_and_recovery_under_postgres_contention(self):
        item = self.reservation("immediate")

        def race(command):
            barrier = Barrier(2)

            def run():
                try:
                    client = self.client_as(self.customer)
                    connection.ensure_connection()
                    pid = connection.connection.info.backend_pid
                    barrier.wait(timeout=10)
                    response = self.post(client, item, command)
                    return pid, response.status_code, response.json()
                finally:
                    connections.close_all()

            with ThreadPoolExecutor(max_workers=2) as executor:
                first, second = [future.result(timeout=20) for future in [executor.submit(run), executor.submit(run)]]
            self.assertNotEqual(first[0], second[0])
            self.assertEqual((first[1], second[1]), (200, 200))
            return first[2], second[2]

        with patch("consultations.service.verified_initial_payment", return_value=True):
            one, two = race("start/")
        self.assertEqual(one["startedAt"], two["startedAt"])
        first, second = race("end/")
        self.assertEqual(first["endedAt"], second["endedAt"])
        recovered = self.client_as(self.lawyer).get(self.url(item)).json()
        self.assertEqual(recovered["state"], "ended")
        self.assertEqual([entry["code"] for entry in recovered["history"]], ["session_started","session_ended"])

    def test_expiry_and_extension_approval_never_apply_extension(self):
        item = self.reservation("immediate")
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.lawyer)
        with patch("consultations.service.verified_initial_payment", return_value=True):
            self.assertEqual(self.post(owner, item, "start/").status_code, 200)
        deadline = Session.objects.get(pk=item.pk).deadline
        key = uuid4()
        with patch("consultations.service.server_now", return_value=deadline):
            recovered = owner.get(self.url(item)).json()
            self.assertEqual(recovered["state"], "ended")
            self.assertEqual(recovered["endedAt"], recovered["deadline"])
            request = self.post(owner, item, "extensions/", {"minutes":15}, HTTP_IDEMPOTENCY_KEY=str(key))
            self.assertEqual(request.status_code, 201)
            same = self.post(owner, item, "extensions/", {"minutes":15}, HTTP_IDEMPOTENCY_KEY=str(key))
            self.assertEqual(same.json()["id"], request.json()["id"])
            action = f"extensions/{request.json()['id']}/review/"
            self.assertEqual(self.post(owner, item, action, {"action":"approve"}).status_code, 403)
            self.assertEqual(self.post(lawyer, item, action, {"action":"available"}).status_code, 200)
            result = self.post(lawyer, item, action,
                               {"action":"approve", "restartAt":(deadline + timedelta(seconds=1)).isoformat()})
            self.assertEqual(result.json()["state"], "awaiting_payment")
            self.assertEqual(Session.objects.get(pk=item.pk).deadline, deadline)
            hold = Extension.objects.get(pk=request.json()["id"]).capacity_hold
            self.assertEqual(hold.state, Reservation.State.HELD)
            self.assertIsNone(hold.request_key)
            self.assertEqual(self.post(owner, item, "extensions/apply/").status_code, 404)
            spec = json.loads((Path(__file__).resolve().parents[1] / "openapi.yaml").read_text())
            for name, result in (("ConsultationSession", recovered), ("ConsultationExtension", result.json())):
                schema = {"$ref":f"#/components/schemas/{name}", "components":spec["components"]}
                Draft202012Validator(schema, format_checker=Draft202012Validator.FORMAT_CHECKER).validate(result)
        with patch("consultations.service.server_now", return_value=deadline+timedelta(minutes=5)):
            self.assertEqual(owner.get(self.url(item)).json()["extensions"][0]["state"], "expired")
            renewed = self.post(owner, item, "extensions/", {"minutes":15},
                                HTTP_IDEMPOTENCY_KEY=str(uuid4()))
            self.assertEqual(renewed.json()["code"], "extension_closed")
            from scheduling.capacity import expire
            expire(self.lawyer.pk, deadline + timedelta(minutes=5))
            hold.refresh_from_db()
            self.assertEqual(hold.state, Reservation.State.EXPIRED)

    def test_early_end_releases_only_unused_capacity_and_can_hold_extension(self):
        item = self.reservation("immediate")
        original = item.slot
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.lawyer)
        with patch("consultations.service.verified_initial_payment", return_value=True), patch(
            "consultations.service.server_now", return_value=self.now
        ):
            self.assertEqual(self.post(owner, item, "start/").status_code, 200)
        actual_end = self.now + timedelta(minutes=1)
        with patch("consultations.service.server_now", return_value=actual_end):
            self.assertEqual(self.post(owner, item, "end/").status_code, 200)
            result = self.post(owner, item, "extensions/", {"minutes":15}, HTTP_IDEMPOTENCY_KEY=str(uuid4()))
            self.assertEqual(result.status_code, 201)
            path = f"extensions/{result.json()['id']}/review/"
            self.assertEqual(self.post(lawyer, item, path, {"action":"available"}).status_code, 200)
            approval = self.post(lawyer, item, path,
                                 {"action":"approve", "restartAt":(actual_end + timedelta(seconds=1)).isoformat()})
            self.assertEqual(approval.status_code, 200, approval.json())
            self.assertEqual(self.post(owner, item, "start/").json()["state"], "ended")
        item.refresh_from_db()
        session = Session.objects.get(pk=item.pk)
        self.assertEqual(item.operational_slot, Range(self.now, actual_end, "[)"))
        self.assertEqual(item.slot, original)
        self.assertEqual(session.deadline, original.upper)
        self.assertEqual(session.ended_at, actual_end)

    def test_end_expiry_extension_and_new_booking_serialize_on_postgres(self):
        for natural in (False, True):
            with self.subTest(natural=natural):
                self.exercise_capacity_race(natural)

    def exercise_capacity_race(self, natural):
        start = self.now + timedelta(hours=4 if natural else 1)
        item = self.reservation("scheduled", start)
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.lawyer)
        with patch("consultations.service.server_now", return_value=start), patch(
            "consultations.service.verified_initial_payment", return_value=True
        ):
            self.assertEqual(self.post(lawyer, item, "ready/").status_code, 200)
            self.assertEqual(self.post(owner, item, "start/").status_code, 200)
        moment = start + (SESSION_DURATION if natural else SESSION_DURATION - timedelta(minutes=2))
        with patch("consultations.service.server_now", return_value=moment-timedelta(seconds=1)):
            extension = self.post(owner, item, "extensions/", {"minutes":15},
                                  HTTP_IDEMPOTENCY_KEY=str(uuid4()))
            self.assertEqual(extension.status_code, 201)
            path = f"extensions/{extension.json()['id']}/review/"
            self.assertEqual(self.post(lawyer, item, path, {"action":"available"}).status_code, 200)
        barrier = Barrier(3)

        def run(actor, action):
            try:
                client = self.client_as(actor)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                barrier.wait(timeout=10)
                return pid, action(client)
            finally:
                connections.close_all()

        def reserve(client):
            return client.post("/api/v1/reservations/", {
                "lawyer":str(self.lawyer.pk), "start":moment.isoformat(),
                "end":(moment+timedelta(minutes=15)).isoformat(),
            }, content_type="application/json")

        with patch("consultations.service.server_now", return_value=moment), patch(
            "scheduling.capacity.server_now", return_value=moment
        ), ThreadPoolExecutor(max_workers=3) as executor:
            jobs = [
                executor.submit(run, self.customer, lambda c: self.post(c, item, "end/")),
                executor.submit(run, self.lawyer, lambda c: self.post(c, item, path, {
                    "action":"approve", "restartAt":(moment + timedelta(seconds=1)).isoformat(),
                })),
                executor.submit(run, self.other, reserve),
            ]
            finished = [job.result(timeout=20) for job in jobs]
        self.assertEqual(len({pid for pid, _ in finished}), 3)
        closed, approved, booked = [response for _, response in finished]
        self.assertEqual(closed.status_code, 200)
        self.assertEqual(Session.objects.get(pk=item.pk).ended_at, moment)
        self.assertEqual(Session.objects.get(pk=item.pk).events.filter(
            code="session_expired" if natural else "session_ended",
        ).count(), 1)
        self.assertIn(approved.status_code, [200, 409])
        self.assertIn(booked.status_code, [201, 409])
        # An approval that wins before early end retains its existing future
        # hold. If it runs after end, it competes for the newly freed interval.
        hold = Extension.objects.get(pk=extension.json()["id"]).capacity_hold
        if hold:
            self.assertNotEqual(approved.status_code == 200, booked.status_code == 201)
        if hold:
            self.assertEqual(hold.state, Reservation.State.HELD)
            if booked.status_code == 201:
                self.assertGreaterEqual(hold.slot.lower, moment+timedelta(minutes=15))
        item.refresh_from_db()
        self.assertEqual(item.slot, Range(start, start+SESSION_DURATION, "[)"))
        self.assertEqual(item.operational_slot.upper, moment)

    def test_exact_late_start_boundary_and_full_duration(self):
        for index, (mode, minutes) in enumerate((("immediate", 10), ("scheduled", 15)), 1):
            with self.subTest(mode=mode):
                booked = self.now + timedelta(hours=index * 3)
                item = self.reservation(mode, booked)
                owner = self.client_as(self.customer)
                if mode == "scheduled":
                    self.assertEqual(self.post(self.client_as(self.lawyer), item, "ready/").status_code, 200)
                limit = booked + timedelta(minutes=minutes)
                with patch("consultations.service.server_now", return_value=limit):
                    self.assertEqual(self.post(owner, item, "start/").json()["code"], "reservation_expired")
                    self.assertEqual(owner.get(self.url(item)).json()["state"], "expired")
                actual = limit - timedelta(microseconds=1)
                with patch("consultations.service.server_now", return_value=actual):
                    self.assertEqual(self.post(owner, item, "start/").json()["code"], "payment_required")
                    with patch("consultations.service.verified_initial_payment", return_value=True):
                        self.assertEqual(self.post(owner, item, "start/").status_code, 200)
                item.refresh_from_db()
                self.assertEqual(item.slot, Range(booked, booked + SESSION_DURATION, "[)"))
                self.assertEqual(item.operational_slot, Range(actual, actual + SESSION_DURATION, "[)"))

    def test_settings_change_applies_only_to_new_bookings_and_invalid_config_stops_start(self):

        future = self.now + timedelta(hours=1)
        owner = self.client_as(self.customer)
        item = self.reservation("scheduled", future)
        with override_settings(CONSULTATION_START_GRACE_MINUTES={"immediate":10, "scheduled":True}):
            self.assertEqual(self.post(owner, item, "start/").json()["code"], "start_policy_unconfigured")
        with override_settings(CONSULTATION_START_GRACE_MINUTES={"immediate":11, "scheduled":21}):
            next_start = future + timedelta(hours=1)
            booking = owner.post("/api/v1/reservations/", {
                "lawyer":str(self.lawyer.pk), "start":next_start.isoformat(),
                "end":(next_start+SESSION_DURATION).isoformat(),
            }, content_type="application/json")
            self.assertEqual(booking.status_code, 201)
            self.assertEqual(Reservation.objects.get(pk=booking.json()["id"]).start_before,
                             next_start+timedelta(minutes=21))
            with patch("consultations.service.server_now", return_value=item.start_before):
                self.assertEqual(self.post(owner, item, "start/").json()["code"], "reservation_expired")

    def test_deadline_backfill_never_reopens_a_short_legacy_booking(self):
        from importlib import import_module

        from django.apps import apps

        migration = import_module("consultations.migrations.0003_booked_start_deadlines")
        item = self.reservation("immediate")
        original = Range(self.now-timedelta(minutes=2), self.now-timedelta(minutes=1), "[)")
        Reservation.objects.filter(pk=item.pk).update(slot=original, start_before=None)
        with connection.schema_editor(atomic=False) as editor:
            migration.populate_deadlines(apps, editor)
        item.refresh_from_db()
        self.assertEqual(item.start_before, original.upper)
        self.assertEqual(self.post(self.client_as(self.customer), item, "start/").json()["code"],
                         "reservation_expired")
