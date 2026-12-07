from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.db import IntegrityError, connection, connections, transaction
from django.test import Client, TransactionTestCase, override_settings
from django.utils import timezone
from psycopg.types.range import Range

from identity.models import User
from qualification.fixtures import qualified_lawyer

from .models import Reservation, WorkWindow


@override_settings(B14_HOLD_TTL=timedelta(minutes=5))
class CapacityTests(TransactionTestCase):
    def setUp(self):
        self.lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        self.customer = User.objects.create_user(username="synthetic_customer")
        self.other = User.objects.create_user(username="synthetic_other")
        self.qualification = qualified_lawyer(self.lawyer)
        self.now = timezone.now()
        self.start = self.now + timedelta(hours=1)
        self.end = self.start + timedelta(minutes=30)
        self.holds_url = "/api/v1/capacity/holds/"
        self.windows_url = "/api/v1/work-windows/"
        self.scheduled = {"lawyer":str(self.lawyer.pk), "mode":"scheduled",
                          "start":self.start.isoformat(), "end":self.end.isoformat()}
        self.window = WorkWindow.objects.create(
            lawyer=self.lawyer, mode="scheduled", slot=Range(self.start, self.end, "[)")
        )

    def client_as(self, actor):
        client = Client()
        client.force_login(actor)
        return client

    def hold(self, client, key, payload=None):
        return client.post(self.holds_url, payload or self.scheduled, content_type="application/json",
                           HTTP_IDEMPOTENCY_KEY=str(key))

    def confirm(self, client, identifier):
        return client.post(f"{self.holds_url}{identifier}/confirm/", {}, content_type="application/json")

    def test_owner_replay_conflict_and_expiry_reuse(self):
        customer = self.client_as(self.customer)
        other = self.client_as(self.other)
        key = uuid4()
        held = self.hold(customer, key)
        self.assertEqual(held.status_code, 201)
        identifier = held.json()["id"]
        replay = self.hold(customer, key)
        self.assertEqual((replay.status_code, replay.json()), (200, held.json()))
        different = self.hold(customer, key, {**self.scheduled, "end":self.start.isoformat()})
        self.assertEqual(different.json()["code"], "idempotency_conflict")
        self.assertEqual(self.confirm(other, identifier).status_code, 404)
        self.assertEqual(self.hold(other, key).json()["code"], "capacity_conflict")
        expires = Reservation.objects.get(pk=identifier).expires_at
        with patch("scheduling.capacity.timezone.now", return_value=expires):
            self.assertEqual(self.confirm(customer, identifier).json()["code"], "hold_expired")
            self.assertEqual(self.hold(customer, key).json()["state"], "expired")
            fresh = self.hold(other, key)
            self.assertEqual(fresh.status_code, 201)
            fresh_id = fresh.json()["id"]
            self.assertNotEqual(fresh_id, identifier)
            self.assertEqual(self.confirm(other, fresh_id).json()["state"], "confirmed")
            self.assertEqual(self.confirm(other, fresh_id).status_code, 200)
        self.assertEqual(Reservation.objects.count(), 2)

    def test_immediate_uses_server_clock_and_policy_fails_closed(self):
        WorkWindow.objects.create(lawyer=self.lawyer, mode="immediate",
                                  slot=Range(self.now, self.now + timedelta(hours=1), "[)"))
        customer = self.client_as(self.customer)
        payload = {"lawyer":str(self.lawyer.pk), "mode":"immediate", "duration_seconds":1800}
        with override_settings(B14_HOLD_TTL=None):
            self.assertEqual(self.hold(customer, uuid4(), payload).json()["code"], "hold_policy_unconfigured")
        self.assertFalse(Reservation.objects.exists())
        with patch("scheduling.capacity.timezone.now", return_value=self.now):
            response = self.hold(customer, uuid4(), payload)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(Reservation.objects.get().slot.lower, self.now)
        self.qualification.license_status = "revoked"
        self.qualification.save()
        self.assertEqual(self.confirm(customer, response.json()["id"]).json()["code"], "lawyer_unavailable")

    def test_window_scope_and_shared_legacy_conflict(self):
        customer = self.client_as(self.customer)
        lawyer = self.client_as(self.lawyer)
        other_lawyer = User.objects.create_user(username="synthetic_lawyer_other", role=User.Role.LAWYER)
        other = self.client_as(other_lawyer)
        item_url = self.windows_url + str(self.window.pk) + "/"
        self.assertEqual(customer.get(self.windows_url).status_code, 403)
        self.assertEqual(other.get(self.windows_url).json(), [])
        self.assertEqual(other.delete(item_url).status_code, 404)
        new_window = {key:self.scheduled[key] for key in ("mode","start","end")}
        self.assertEqual(lawyer.post(self.windows_url, new_window, content_type="application/json").status_code, 409)
        held = self.hold(customer, uuid4())
        legacy = {key:self.scheduled[key] for key in ("lawyer", "start", "end")}
        self.assertEqual(customer.post("/api/v1/reservations/", legacy, content_type="application/json")
                         .json()["code"], "capacity_conflict")
        self.assertEqual(lawyer.delete(item_url).json()["code"], "capacity_in_use")
        deadline = Reservation.objects.get(pk=held.json()["id"]).expires_at
        with patch("scheduling.capacity.timezone.now", return_value=deadline):
            self.assertEqual(lawyer.delete(item_url).status_code, 204)
            self.assertEqual(customer.post("/api/v1/reservations/", legacy, content_type="application/json")
                             .json()["code"], "capacity_unavailable")

    def test_racing_duplicate_claims_use_one_row_and_postgres_constraint_blocks_overlap(self):
        barrier = Barrier(3)
        key = uuid4()

        def run(actor, request_key):
            try:
                client = self.client_as(actor)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                barrier.wait(timeout=10)
                response = self.hold(client, request_key)
                return pid, response.status_code, response.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as executor:
            first = executor.submit(run, self.customer, key)
            replay = executor.submit(run, self.customer, key)
            other = executor.submit(run, self.other, uuid4())
            results = [job.result(timeout=20) for job in (first, replay, other)]
        self.assertEqual(len({result[0] for result in results}), 3)
        self.assertEqual(Reservation.objects.count(), 1)
        if results[2][1] == 201:
            self.assertEqual([result[1] for result in results[:2]], [409, 409])
        else:
            self.assertEqual(sorted(result[1] for result in results[:2]), [200, 201])
            self.assertEqual(results[0][2]["id"], results[1][2]["id"])
            self.assertEqual(results[2][1], 409)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Reservation.objects.create(lawyer=self.lawyer, customer=self.other,
                                       slot=Range(self.start, self.end, "[)"))

    def test_unzoned_out_of_window_and_cross_mode_overlap(self):
        customer = self.client_as(self.customer)
        self.assertEqual(self.hold(customer, uuid4(), {**self.scheduled, "start":"2099-01-01T10:00:00"})
                         .status_code, 400)
        self.assertEqual(self.hold(customer, uuid4(), {**self.scheduled,
                         "end":(self.end + timedelta(seconds=1)).isoformat()}).json()["code"], "capacity_unavailable")
        WorkWindow.objects.create(lawyer=self.lawyer, mode="immediate",
                                  slot=Range(self.now, self.end, "[)"))
        self.assertEqual(self.hold(customer, uuid4()).status_code, 201)
        payload = {"lawyer":str(self.lawyer.pk), "mode":"immediate", "duration_seconds":5400}
        with patch("scheduling.capacity.timezone.now", return_value=self.now):
            self.assertEqual(self.hold(customer, uuid4(), payload).json()["code"], "capacity_conflict")

    def test_capacity_api_response_schemas_match(self):
        import json
        from pathlib import Path

        from jsonschema import Draft202012Validator

        spec = json.loads((Path(__file__).resolve().parents[1] / "openapi.yaml").read_text())

        def validate(path, method, status, response):
            self.assertEqual(response.status_code, status)
            schema = spec["paths"][path][method]["responses"][str(status)]["content"]["application/json"]["schema"]
            resolved = {**schema, "components": spec["components"]}
            Draft202012Validator(resolved, format_checker=Draft202012Validator.FORMAT_CHECKER).validate(response.json())

        owner = self.client_as(self.customer)
        key = uuid4()
        validate(self.windows_url, "get", 200, self.client_as(self.lawyer).get(self.windows_url))
        created = self.hold(owner, key)
        validate(self.holds_url, "post", 201, created)
        validate(self.holds_url, "post", 200, self.hold(owner, key))
        validate(self.holds_url, "post", 409, self.hold(self.client_as(self.other), uuid4()))
        validate(self.holds_url+"{identifier}/confirm/", "post", 200,
                 self.confirm(owner, created.json()["id"]))

    def test_confirm_rechecks_deadline_after_qualification_lookup_and_requires_csrf(self):
        from .capacity import check_qualification

        owner = self.client_as(self.customer)
        created = self.hold(owner, uuid4())
        identifier = created.json()["id"]
        guarded = Client(enforce_csrf_checks=True)
        guarded.force_login(self.customer)
        self.assertEqual(self.confirm(guarded, identifier).status_code, 403)

        deadline = Reservation.objects.get(pk=identifier).expires_at
        current = deadline - timedelta(microseconds=1)

        def lookup(lawyer):
            nonlocal current
            check_qualification(lawyer)
            current = deadline

        with patch("scheduling.capacity.timezone.now", side_effect=lambda: current), \
                patch("scheduling.capacity.check_qualification", side_effect=lookup):
            self.assertEqual(self.confirm(owner, identifier).json()["code"], "hold_expired")
        self.assertEqual(Reservation.objects.get(pk=identifier).state, Reservation.State.EXPIRED)

    def test_booking_mode_survives_confirmation_expiry_and_recovery(self):
        WorkWindow.objects.create(
            lawyer=self.lawyer, mode="immediate", slot=Range(self.now, self.now + timedelta(hours=1), "[)")
        )
        owner = self.client_as(self.customer)
        immediate = {"lawyer":str(self.lawyer.pk), "mode":"immediate", "duration_seconds":1800}
        for payload in (self.scheduled, immediate):
            with self.subTest(mode=payload["mode"]), patch("scheduling.capacity.timezone.now", return_value=self.now):
                created = self.hold(owner, uuid4(), payload)
                self.assertEqual(created.status_code, 201)
                self.assertEqual(created.json().get("mode"), payload["mode"])
                identifier = created.json()["id"]
                recovered = owner.get(f"{self.holds_url}{identifier}/")
                self.assertEqual(recovered.json()["mode"], payload["mode"])
                deadline = Reservation.objects.get(pk=identifier).expires_at
                with patch("scheduling.capacity.timezone.now", return_value=deadline):
                    expired = owner.get(f"{self.holds_url}{identifier}/").json()
                    self.assertEqual((expired["state"], expired["mode"]), ("expired", payload["mode"]))
                    self.assertEqual(self.confirm(owner, identifier).json()["code"], "hold_expired")
                    self.assertEqual(Reservation.objects.get(pk=identifier).mode, payload["mode"])
                    newer = self.hold(owner, uuid4(), payload)
                    self.assertEqual(newer.status_code, 201)
                    identifier = newer.json()["id"]
                    self.assertEqual(self.confirm(owner, identifier).json()["mode"], payload["mode"])
                    self.assertEqual(owner.get(f"/api/v1/reservations/{identifier}/").json()["mode"], payload["mode"])

    def test_unknown_legacy_mode_remains_readable_but_cannot_be_confirmed(self):
        item = Reservation.objects.create(
            lawyer=self.lawyer, customer=self.customer, slot=Range(self.start, self.end, "[)"),
            request_key=uuid4(), state=Reservation.State.HELD, expires_at=self.now+timedelta(minutes=1),
        )
        owner = self.client_as(self.customer)
        other = self.client_as(self.other)
        url = f"{self.holds_url}{item.pk}/"
        self.assertEqual(other.get(url).status_code, 404)
        self.assertEqual(owner.get(url).json()["mode"], "unknown")
        self.assertEqual(self.confirm(owner, item.pk).json()["code"], "booking_mode_unknown")
        item.refresh_from_db()
        self.assertEqual(item.state, Reservation.State.HELD)

    def test_confirmation_racing_shift_withdrawal_protects_confirmed_reservation(self):
        hold = self.hold(self.client_as(self.customer), uuid4())
        identifier = hold.json()["id"]
        barrier = Barrier(2)
        url = f"{self.windows_url}{self.window.pk}/"

        def run(actor, action):
            try:
                client = self.client_as(actor)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                barrier.wait(timeout=10)
                return pid, action(client)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as executor:
            first = executor.submit(run, self.customer, lambda client: self.confirm(client, identifier))
            second = executor.submit(run, self.lawyer, lambda client: client.delete(url))
            confirm_pid, confirmed = first.result(timeout=20)
            withdraw_pid, withdrawal = second.result(timeout=20)
        self.assertNotEqual(confirm_pid, withdraw_pid)
        self.assertEqual(confirmed.status_code, 200)
        self.assertEqual(withdrawal.json()["code"], "capacity_in_use")
        self.assertEqual(Reservation.objects.get(pk=identifier).state, Reservation.State.CONFIRMED)
        self.assertTrue(WorkWindow.objects.get(pk=self.window.pk).active)
        self.assertEqual(self.client_as(self.lawyer).delete(url).json()["code"], "capacity_in_use")

    def test_confirmation_waits_for_concurrent_qualification_revocation(self):
        from threading import Event
        from time import monotonic, sleep

        from qualification.models import Application

        identifier = self.hold(self.client_as(self.customer), uuid4()).json()["id"]
        declared = self.client_as(self.lawyer)
        attempted = Event()
        worker = {}

        def confirmation():
            try:
                owner = self.client_as(self.customer)
                connection.ensure_connection()
                worker["pid"] = connection.connection.info.backend_pid
                attempted.set()
                return self.confirm(owner, identifier)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=1) as executor:
            with transaction.atomic():
                Application.objects.select_for_update().get(pk=self.qualification.pk)
                future = executor.submit(confirmation)
                self.assertTrue(attempted.wait(10))
                self.assertNotEqual(worker["pid"], connection.connection.info.backend_pid)
                deadline = monotonic() + 10
                while True:
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT cardinality(pg_blocking_pids(%s))", [worker["pid"]])
                        if cursor.fetchone()[0]:
                            break
                    if monotonic() >= deadline:
                        self.fail("Confirmation did not wait for the qualification row")
                    sleep(.02)
                result = declared.post("/api/v1/qualification/declare/", {"action":"revoke"},
                                       content_type="application/json")
                self.assertEqual(result.status_code, 200)
            result = future.result(timeout=15)
        self.assertEqual(result.json()["code"], "lawyer_unavailable")
        self.assertEqual(Reservation.objects.get(pk=identifier).state, Reservation.State.HELD)
