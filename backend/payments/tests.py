from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

from django.db import connection, connections
from django.test import Client, TransactionTestCase, override_settings
from django.utils.timezone import now
from psycopg.types.range import Range

from identity.models import User
from qualification.fixtures import qualified_lawyer
from scheduling.models import Reservation, WorkWindow

from .models import Quote, Settlement


@override_settings(SIMULATED_PAYMENTS_ENABLED=True)
class PaymentTests(TransactionTestCase):
    def setUp(self):
        self.customer = User.objects.create_user(username="synthetic_owner")
        self.other = User.objects.create_user(username="synthetic_other")
        lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        qualified_lawyer(lawyer)
        start = now()
        self.reservation = Reservation.objects.create(
            lawyer=lawyer, customer=self.customer, mode="immediate",
            slot=Range(start, start+timedelta(minutes=30), "[)"),
            start_before=start+timedelta(minutes=10),
        )
        WorkWindow.objects.create(lawyer=lawyer, mode="immediate",
                                  slot=Range(start, start+timedelta(hours=1), "[)"))
        self.quote = Quote.objects.create(reservation=self.reservation, amount_toman=450000,
                                          tariff_version="synthetic-fixture", expires_at=start+timedelta(minutes=5))
        self.url = f"/api/v1/reservations/{self.reservation.pk}/simulated-payment/"

    def client_as(self, actor):
        client = Client()
        client.force_login(actor)
        return client

    def pay(self, client, outcome="approved"):
        return client.post(self.url, {"outcome":outcome}, content_type="application/json")

    def test_owner_failure_expiry_and_rollback(self):
        owner = self.client_as(self.customer)
        self.assertEqual(self.pay(self.client_as(self.other)).status_code, 404)
        self.assertEqual(self.pay(owner, "declined").json()["code"], "simulation_declined")
        with patch("payments.service.server_now", return_value=self.quote.expires_at):
            self.assertEqual(self.pay(owner).json()["code"], "quote_expired")
        with patch("payments.service.server_now", return_value=self.reservation.start_before):
            self.assertEqual(self.pay(owner).json()["code"], "reservation_expired")
        create = Settlement.objects.create

        def abort(**values):
            create(**values)
            raise RuntimeError("synthetic transaction failure")

        owner.raise_request_exception = False
        with patch.object(Settlement.objects, "create", side_effect=abort):
            self.assertEqual(self.pay(owner).status_code, 500)
        self.assertFalse(Settlement.objects.exists())
        self.assertEqual(owner.get(self.url).status_code, 404)

    def test_concurrent_replay_and_verified_initial_start(self):
        gate = Barrier(3)

        def compete():
            try:
                client = self.client_as(self.customer)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                result = self.pay(client)
                return pid, result.status_code, result.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            outcomes = list(pool.map(lambda _: compete(), range(3)))
        self.assertEqual(len({entry[0] for entry in outcomes}), 3)
        self.assertEqual(sorted(entry[1] for entry in outcomes), [200, 200, 201])
        self.assertEqual(len({entry[2]["receiptId"] for entry in outcomes}), 1)
        self.assertEqual(Settlement.objects.count(), 1)
        client = self.client_as(self.customer)
        self.assertEqual(client.get(self.url).json(), outcomes[0][2])
        start = client.post(f"/api/v1/consultations/{self.reservation.pk}/start/", {},
                            content_type="application/json")
        self.assertEqual(start.json()["state"], "active")

    def test_no_default_enablement_or_client_supplied_price(self):
        client = self.client_as(self.customer)
        with override_settings(SIMULATED_PAYMENTS_ENABLED=False):
            self.assertEqual(self.pay(client).json()["code"], "simulation_disabled")
        request = client.post(self.url, {"outcome":"approved","amountToman":1}, content_type="application/json")
        self.assertEqual(request.status_code, 400)
        self.quote.delete()
        self.assertEqual(self.pay(client).json()["code"], "tariff_unavailable")
        self.assertFalse(Settlement.objects.exists())

    def test_receipt_contract_csrf_and_expired_capacity(self):
        import json
        from pathlib import Path

        from jsonschema import Draft202012Validator

        client = Client(enforce_csrf_checks=True)
        client.force_login(self.customer)
        self.assertEqual(self.pay(client).status_code, 403)
        owner = self.client_as(self.customer)
        self.reservation.state = Reservation.State.EXPIRED
        self.reservation.expires_at = now()
        self.reservation.save(update_fields=["state", "expires_at"])
        self.assertEqual(self.pay(owner).status_code, 404)
        self.assertFalse(Settlement.objects.exists())
        self.reservation.state = Reservation.State.CONFIRMED
        self.reservation.expires_at = None
        self.reservation.save(update_fields=["state", "expires_at"])
        paid = self.pay(owner)
        self.assertEqual(paid.status_code, 201)
        spec = json.loads((Path(__file__).resolve().parents[1] / "openapi.yaml").read_text())
        schema = spec["paths"]["/api/v1/reservations/{identifier}/simulated-payment/"]["post"][
            "responses"]["201"]["content"]["application/json"]["schema"]
        Draft202012Validator({**schema, "components": spec["components"]},
                             format_checker=Draft202012Validator.FORMAT_CHECKER).validate(paid.json())
        self.assertEqual(self.client_as(self.other).get(self.url).status_code, 404)

    @override_settings(B14_HOLD_TTL=timedelta(minutes=5))
    def test_tariff_versions_and_channels_freeze_at_booking(self):
        lawyer = self.client_as(self.reservation.lawyer)
        owner = self.client_as(self.customer)
        other = self.client_as(self.other)
        tariffs = "/api/v1/tariffs/"
        old = lawyer.post(tariffs, {"amountToman":"420000"}, content_type="application/json").json()
        self.assertEqual(other.post(tariffs, {"amountToman":1}, content_type="application/json").status_code, 403)
        self.assertEqual(lawyer.post(tariffs, {"amountToman":1,"lawyer":str(self.other.pk)},
                                     content_type="application/json").status_code, 400)
        base = now()+timedelta(hours=1)
        WorkWindow.objects.create(lawyer=self.reservation.lawyer, mode="scheduled",
                                  slot=Range(base, base+timedelta(hours=3), "[)"))
        holds = "/api/v1/capacity/holds/"
        from uuid import uuid4

        def book(channel, index):
            start = base + timedelta(minutes=30*index)
            return owner.post(holds, {"mode":"scheduled","lawyer":str(self.reservation.lawyer_id),
                                      "start":start.isoformat(),"end":(start+timedelta(minutes=30)).isoformat(),
                                      "channel":channel}, content_type="application/json", HTTP_IDEMPOTENCY_KEY=str(uuid4()))

        for index, channel in enumerate(("text","audio","video")):
            result = book(channel, index)
            self.assertEqual(result.status_code, 201, result.json())
            self.assertEqual(result.json()["quote"], {
                "amountToman":"420000","tariffVersion":old["version"],"channel":channel,"durationMinutes":30,
            })
        identifier = result.json()["id"]
        lawyer.post(tariffs, {"amountToman":"600000"}, content_type="application/json")
        self.assertEqual(len(lawyer.get(tariffs).json()), 2)
        self.assertEqual(book("text", 3).json()["quote"]["amountToman"], "600000")
        self.assertEqual(owner.get(f"{holds}{identifier}/").json()["quote"]["amountToman"], "420000")
        self.assertEqual(other.get(f"{holds}{identifier}/").status_code, 404)
        self.assertEqual(owner.post(f"{holds}{identifier}/confirm/", {"amountToman":1},
                                    content_type="application/json").status_code, 400)
        confirmed = owner.post(f"{holds}{identifier}/confirm/", {}, content_type="application/json")
        self.assertEqual(confirmed.json()["quote"]["amountToman"], "420000")

    @override_settings(B14_HOLD_TTL=timedelta(minutes=5))
    def test_exact_amount_contract_consumed_by_javascript(self):
        import json
        import subprocess
        from uuid import uuid4

        from .amounts import MAX_AMOUNT

        lawyer = self.client_as(self.reservation.lawyer)
        owner = self.client_as(self.customer)
        tariffs = "/api/v1/tariffs/"
        start_at = now() + timedelta(hours=1)
        WorkWindow.objects.create(lawyer=self.reservation.lawyer, mode="scheduled",
                                  slot=Range(start_at, start_at + timedelta(hours=4), "[)"))
        for index, value in enumerate((420000, 9007199254740991, 9007199254740992, 9007199254740993, MAX_AMOUNT)):
            with self.subTest(value=value):
                exact = str(value)
                tariff = lawyer.post(tariffs, {"amountToman": exact}, content_type="application/json")
                self.assertEqual(tariff.status_code, 201, tariff.json())
                begin = start_at + timedelta(minutes=30 * index)
                hold = owner.post("/api/v1/capacity/holds/", {
                    "lawyer":str(self.reservation.lawyer_id), "mode":"scheduled", "channel":"text",
                    "start":begin.isoformat(), "end":(begin + timedelta(minutes=30)).isoformat(),
                }, content_type="application/json", HTTP_IDEMPOTENCY_KEY=str(uuid4()))
                self.assertEqual(hold.status_code, 201, hold.json())
                identifier = hold.json()["id"]
                confirmed = owner.post(f"/api/v1/capacity/holds/{identifier}/confirm/", {},
                                       content_type="application/json")
                self.assertEqual(confirmed.status_code, 200, confirmed.json())
                payment = f"/api/v1/reservations/{identifier}/simulated-payment/"
                paid = owner.post(payment, {"outcome":"approved"}, content_type="application/json")
                self.assertEqual(paid.status_code, 201, paid.json())
                receipts = owner.get(payment), owner.post(payment, {"outcome":"approved"}, content_type="application/json")
                self.assertTrue(all(item.status_code == 200 and item.json() == paid.json() for item in receipts))
                self.assertEqual(Quote.objects.get(reservation_id=identifier).amount_toman, value)
                subprocess.run(["node", "-e", """
                    const assert = require('node:assert/strict');
                    const [tariff, hold, confirmation, receipt] =
                      JSON.parse(require('node:fs').readFileSync(0, 'utf8')).map(JSON.parse);
                    for (const amount of [tariff.amountToman, hold.quote.amountToman,
                                          confirmation.quote.amountToman, receipt.amountToman]) {
                      assert.equal(amount, process.argv[1]);
                      assert.equal(BigInt(amount).toString(), amount);
                      assert.equal(new Intl.NumberFormat('en-US', {useGrouping:false}).format(BigInt(amount)), amount);
                    }
                """, exact], input=json.dumps([item.content.decode() for item in (tariff, hold, confirmed, paid)]),
                    text=True, check=True, timeout=10)
        for invalid in (0, 420000, 9007199254740993, True, None, "0", "01", "-1", "+1", "1.0", "1e3",
                        " 1", "1\n", "۱۲", str(MAX_AMOUNT + 1), "9" * 25):
            with self.subTest(invalid=invalid):
                self.assertEqual(lawyer.post(tariffs, {"amountToman":invalid},
                                             content_type="application/json").status_code, 400)

    def test_extension_receipt_and_capacity_commit_together(self):
        from uuid import uuid4

        from consultations.models import Extension, Session

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.reservation.lawyer)
        root = f"/api/v1/consultations/{self.reservation.pk}/"

        def post(client, suffix, data, **headers):
            return client.post(root+suffix, data, content_type="application/json", **headers)

        self.assertEqual(self.pay(owner).status_code, 201)
        self.assertEqual(post(owner, "start/", {}).status_code, 200)
        prior = Session.objects.get(pk=self.reservation.pk).deadline
        with patch("consultations.service.server_now", return_value=prior - timedelta(minutes=5)):
            requested = post(owner, "extensions/", {"minutes":15}, HTTP_IDEMPOTENCY_KEY=str(uuid4())).json()
        self.assertEqual(requested["amountToman"], "225000")
        extension_id = requested["id"]
        payment = f"extensions/{extension_id}/simulated-payment/"
        review = f"extensions/{extension_id}/review/"
        self.assertEqual(post(owner, payment, {"outcome":"approved"}).status_code, 409)
        self.assertEqual(post(lawyer, review, {"action":"available"}).status_code, 200)
        approved = post(lawyer, review, {"action":"approve"})
        self.assertEqual(approved.status_code, 200, approved.json())
        self.assertEqual(post(self.client_as(self.other), payment, {"outcome":"approved"}).status_code, 404)
        self.assertEqual(post(owner, payment, {"outcome":"declined"}).json()["code"], "simulation_declined")
        from .models import ExtensionSettlement
        create = ExtensionSettlement.objects.create

        def abort(**values):
            create(**values)
            raise RuntimeError("synthetic transaction failure")

        owner.raise_request_exception = False
        with patch.object(ExtensionSettlement.objects, "create", side_effect=abort):
            self.assertEqual(post(owner, payment, {"outcome":"approved"}).status_code, 500)
        self.assertFalse(ExtensionSettlement.objects.exists())
        self.assertEqual(Session.objects.get(pk=self.reservation.pk).deadline, prior)
        self.assertEqual(Extension.objects.get(pk=extension_id).state, Extension.State.APPROVED)
        deadline = Extension.objects.get(pk=extension_id).payment_deadline
        with patch("payments.service.server_now", return_value=deadline):
            self.assertEqual(post(owner, payment, {"outcome":"approved"}).json()["code"],
                             "extension_not_payable")
        gate = Barrier(3)

        def compete():
            try:
                client = self.client_as(self.customer)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                return pid, post(client, payment, {"outcome":"approved"})
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            outcomes = list(pool.map(lambda _: compete(), range(3)))
        self.assertEqual(len({entry[0] for entry in outcomes}), 3)
        self.assertEqual(sorted(response.status_code for _, response in outcomes), [200, 200, 201])
        self.assertEqual(len({response.json()["receiptId"] for _, response in outcomes}), 1)
        result = outcomes[0][1]
        self.assertEqual(result.json()["amountToman"], "225000")
        self.assertEqual(post(owner, payment, {"outcome":"approved"}).json(), result.json())
        self.assertEqual(owner.get(root+payment).json(), result.json())
        self.assertEqual(Session.objects.get(pk=self.reservation.pk).deadline, prior+timedelta(minutes=15))
        self.assertEqual(ExtensionSettlement.objects.count(), 1)

    def test_payment_failure_history_survives_expiry_and_rollback(self):
        from uuid import uuid4

        from django.db import OperationalError

        from consultations.models import Extension, Session
        from consultations.service import request_extension, review_extension, start
        from qualification.models import Application
        from scheduling.capacity import CapacityError

        from .models import ExtensionSettlement
        from .service import simulate_extension

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        owner = self.client_as(self.customer)
        self.assertEqual(self.pay(owner).status_code, 201)
        identifier = self.reservation.pk
        session = start(self.customer, identifier)
        deadline = session.deadline
        lawyer = self.reservation.lawyer
        with patch("consultations.service.server_now", return_value=deadline - timedelta(minutes=5)):
            _, extension, _ = request_extension(self.customer, identifier, uuid4(), 15)
            review_extension(lawyer, identifier, extension.pk, "available")
            review_extension(lawyer, identifier, extension.pk, "approve")
        extension.refresh_from_db()
        hold = extension.capacity_hold
        root = f"/api/v1/consultations/{identifier}/"
        payment = root + f"extensions/{extension.pk}/simulated-payment/"
        before = deadline - timedelta(minutes=4)

        with patch("payments.service.server_now", return_value=before):
            Application.objects.filter(user=lawyer).update(license_status="suspended")
            self.assertEqual(owner.post(payment, {"outcome": "approved"},
                                        content_type="application/json").json()["code"], "lawyer_unavailable")
            Application.objects.filter(user=lawyer).update(license_status="active")
            hold.state = Reservation.State.EXPIRED
            hold.save(update_fields=["state"])
            self.assertEqual(owner.post(payment, {"outcome": "approved"},
                                        content_type="application/json").json()["code"], "extension_hold_invalid")
            hold.state = Reservation.State.HELD
            hold.save(update_fields=["state"])
            windows = WorkWindow.objects.filter(lawyer=lawyer)
            windows.update(active=False)
            self.assertEqual(owner.post(payment, {"outcome": "approved"},
                                        content_type="application/json").json()["code"], "capacity_unavailable")
            windows.update(active=True)

            class SerializationFailure(Exception):
                sqlstate = "40001"

            create = ExtensionSettlement.objects.create

            def abort(**values):
                create(**values)
                raise OperationalError("synthetic-confidential-marker") from SerializationFailure()

            with patch.object(ExtensionSettlement.objects, "create", side_effect=abort):
                with self.assertRaises(OperationalError):
                    simulate_extension(self.customer, identifier, extension.pk, "approved")
        self.assertFalse(ExtensionSettlement.objects.exists())
        self.assertEqual(Session.objects.get(pk=identifier).deadline, deadline)
        hold.refresh_from_db()
        self.assertEqual(hold.state, Reservation.State.HELD)
        with patch("consultations.service.server_now", return_value=deadline):
            recovered = self.client_as(self.customer).get(root)
        payload = recovered.json()["extensions"][0]
        self.assertCountEqual([failure["code"] for failure in payload["failures"]], [
            "lawyer_unavailable", "extension_hold_invalid", "capacity_unavailable", "temporarily_unavailable",
        ])
        self.assertNotIn("synthetic-confidential-marker", recovered.content.decode())
        self.assertEqual(self.client_as(self.other).get(root).status_code, 404)
        with patch("payments.service.server_now", return_value=before):
            receipt, created = simulate_extension(self.customer, identifier, extension.pk, "approved")
            replay, duplicate = simulate_extension(self.customer, identifier, extension.pk, "approved")
        self.assertTrue(created)
        self.assertFalse(duplicate)
        self.assertEqual(receipt.pk, replay.pk)
        self.assertEqual(extension.failures.count(), 4)

    def test_extension_payment_cannot_move_approved_hold(self):
        from uuid import uuid4

        from consultations.models import Extension, Session
        from consultations.service import request_extension, review_extension, start
        from scheduling.capacity import CapacityError

        from .models import ExtensionSettlement
        from .service import simulate_extension

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        self.assertEqual(self.pay(self.client_as(self.customer)).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        prior = session.deadline
        lawyer = self.reservation.lawyer
        with patch("consultations.service.server_now", return_value=prior):
            _, extension, _ = request_extension(self.customer, self.reservation.pk, uuid4(), 15)
            review_extension(lawyer, self.reservation.pk, extension.pk, "available")
            review_extension(lawyer, self.reservation.pk, extension.pk, "approve", prior + timedelta(seconds=1))
        extension.refresh_from_db()
        hold = extension.capacity_hold
        approved_slot = hold.slot
        with patch("payments.service.server_now", return_value=prior + timedelta(seconds=2)):
            with self.assertRaises(CapacityError) as rejected:
                simulate_extension(self.customer, self.reservation.pk, extension.pk, "approved")
        self.assertEqual(rejected.exception.code, "extension_not_payable")
        self.assertFalse(ExtensionSettlement.objects.exists())
        hold.refresh_from_db()
        self.assertEqual(hold.state, Reservation.State.HELD)
        self.assertEqual(hold.slot, approved_slot)
        self.assertIsNone(hold.operational_slot)
        self.assertEqual(Session.objects.get(pk=self.reservation.pk).deadline, prior)
        self.assertEqual(Extension.objects.get(pk=extension.pk).state, Extension.State.APPROVED)

    def test_post_end_extension_uses_fixed_future_interval(self):
        from datetime import datetime
        from uuid import uuid4

        from consultations.models import Session
        from consultations.service import end, start

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.reservation.lawyer)
        self.assertEqual(self.pay(owner).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        stopped = session.started_at + timedelta(minutes=1)
        with patch("consultations.service.server_now", return_value=stopped):
            end(self.customer, self.reservation.pk)
        root = f"/api/v1/consultations/{self.reservation.pk}/"
        restart = stopped + timedelta(minutes=10)

        def post(client, when, suffix, data, **headers):
            with patch("consultations.service.server_now", return_value=when):
                return client.post(root + suffix, data, content_type="application/json", **headers)

        with override_settings(CONSULTATION_EXTENSION_POLICY={"after_end": True}):
            invalid = post(owner, stopped, "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=str(uuid4()))
        self.assertEqual(invalid.json()["code"], "extension_policy_unconfigured")
        key = str(uuid4())
        requested = post(owner, stopped + timedelta(minutes=4, seconds=59),
                         "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(requested.status_code, 201, requested.json())
        extension_id = requested.json()["id"]
        for minutes in (5, 6):
            rejected = post(owner, stopped + timedelta(minutes=minutes),
                            "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=str(uuid4()))
            self.assertEqual(rejected.json()["code"], "extension_closed")
        replay = post(owner, stopped + timedelta(minutes=6),
                      "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.json()["id"], extension_id)
        review = f"extensions/{extension_id}/review/"
        after_cutoff = stopped + timedelta(minutes=5)
        self.assertEqual(post(lawyer, after_cutoff, review, {"action": "available"}).status_code, 200)
        self.assertEqual(post(lawyer, after_cutoff, review, {"action": "approve"}).json()["code"],
                         "future_restart_required")
        windows = WorkWindow.objects.filter(lawyer=self.reservation.lawyer)
        windows.update(active=False)
        unavailable = post(lawyer, after_cutoff, review,
                           {"action": "approve", "restartAt": restart.isoformat()})
        self.assertEqual(unavailable.json()["code"], "capacity_unavailable")
        windows.update(active=True)
        approved = post(lawyer, after_cutoff, review,
                        {"action": "approve", "restartAt": restart.isoformat()})
        self.assertEqual(approved.status_code, 200, approved.json())
        self.assertEqual(datetime.fromisoformat(approved.json()["startsAt"]), restart)
        self.assertEqual(approved.json()["amountToman"], "225000")
        payment = f"extensions/{extension_id}/simulated-payment/"
        from django.db import transaction

        with transaction.atomic():
            windows.update(active=False)
            with patch("payments.service.server_now", return_value=after_cutoff + timedelta(seconds=1)):
                denied = owner.post(root + payment, {"outcome": "approved"}, content_type="application/json")
            self.assertEqual(denied.json()["code"], "capacity_unavailable")
            with patch("consultations.service.server_now", return_value=restart):
                expired = self.client_as(self.customer).get(root).json()["extensions"][0]
            self.assertEqual(expired["reason"], "payment_timeout")
            self.assertEqual({(item["operation"], item["code"]) for item in expired["failures"]}, {
                ("approval", "capacity_unavailable"), ("payment", "capacity_unavailable"),
                ("lifecycle", "payment_timeout"),
            })
            transaction.set_rollback(True)

        with patch("payments.service.server_now", return_value=after_cutoff + timedelta(seconds=1)):
            paid = owner.post(root + payment, {"outcome": "approved"}, content_type="application/json")
        self.assertEqual(paid.status_code, 201, paid.json())
        self.assertEqual(owner.get(root + payment).json(), paid.json())
        self.assertEqual(owner.post(root + payment, {"outcome": "approved"},
                                    content_type="application/json").json(), paid.json())
        for when, state in ((after_cutoff, "scheduled"), (restart, "active"),
                            (restart + timedelta(minutes=15), "ended")):
            with patch("consultations.service.server_now", return_value=when):
                recovered = owner.get(root).json()
            self.assertEqual(recovered["state"], state)
            self.assertEqual(datetime.fromisoformat(recovered["resumesAt"]), restart)
        session.refresh_from_db()
        self.assertEqual(session.active_capacity.operational_slot, Range(restart, restart + timedelta(minutes=15), "[)"))
        self.assertEqual(session.events.get(code="session_ended").at, stopped)

    def test_response_timeout_allows_one_replacement_under_postgres_race(self):
        from uuid import uuid4

        from consultations.models import Extension
        from consultations.service import extension_reason, request_extension, review_extension, start
        from scheduling.capacity import CapacityError

        self.assertEqual(self.pay(self.client_as(self.customer)).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        identifier = self.reservation.pk
        deadline = session.deadline
        key = uuid4()
        with patch("consultations.service.server_now", return_value=deadline - timedelta(minutes=5)):
            _, original, _ = request_extension(self.customer, identifier, key, 15)
            with self.assertRaises(CapacityError) as waiting:
                request_extension(self.customer, identifier, uuid4(), 15)
            self.assertEqual(waiting.exception.code, "extension_pending")
            _, available = review_extension(self.reservation.lawyer, identifier, original.pk, "available")
            self.assertEqual(available.response_deadline, deadline)
            self.assertIsNone(available.capacity_hold_id)

        gate = Barrier(2)

        def compete():
            try:
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                try:
                    _, replacement, _ = request_extension(self.customer, identifier, uuid4(), 15)
                except CapacityError as error:
                    return pid, error.code
                return pid, replacement.pk
            finally:
                connections.close_all()

        with patch("consultations.service.server_now", return_value=deadline), ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(lambda _: compete(), range(2)))
        self.assertEqual(len({pid for pid, _ in outcomes}), 2)
        self.assertEqual(sum(value == "extension_pending" for _, value in outcomes), 1)
        replacement = Extension.objects.get(replaces=original)
        self.assertIn(replacement.pk, [value for _, value in outcomes])
        self.assertEqual(replacement.response_deadline, deadline + timedelta(minutes=5))
        self.assertEqual(extension_reason(original, session, deadline), "lawyer_response_timeout")
        from django.conf import settings
        with override_settings(CONSULTATION_EXTENSION_POLICY=settings.CONSULTATION_EXTENSION_POLICY | {"after_end": 6}), patch(
            "consultations.service.server_now", return_value=replacement.response_deadline,
        ):
            with self.assertRaises(CapacityError) as limit:
                request_extension(self.customer, identifier, uuid4(), 15)
            self.assertEqual(limit.exception.code, "extension_pending")

        with patch("consultations.service.server_now", return_value=replacement.response_deadline):
            with self.assertRaises(CapacityError) as closed:
                request_extension(self.customer, identifier, uuid4(), 15)
            self.assertEqual(closed.exception.code, "extension_closed")
            _, replay, created = request_extension(self.customer, identifier, replacement.request_key, 15)
        self.assertFalse(created)
        self.assertEqual(replay.response_deadline, replacement.response_deadline)

    def test_terminal_extension_reasons_never_permit_replacement(self):
        from uuid import uuid4

        from django.db import transaction

        from consultations.models import Extension
        from consultations.service import end, extension_reason, request_extension, start
        from scheduling.capacity import CapacityError

        self.assertEqual(self.pay(self.client_as(self.customer)).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        stopped = session.started_at + timedelta(minutes=1)
        with patch("consultations.service.server_now", return_value=stopped):
            session = end(self.customer, self.reservation.pk)
        for state, issue, reason in (
            (Extension.State.REJECTED, "", "lawyer_rejected"),
            (Extension.State.APPROVED, "", "payment_timeout"),
            (Extension.State.REVIEW, "capacity_conflict", "lawyer_response_timeout"),
        ):
            with self.subTest(reason=reason), transaction.atomic():
                original = Extension.objects.create(
                    session=session, request_key=uuid4(), minutes=15, state=state,
                    response_deadline=stopped, payment_deadline=stopped, capacity_issue=issue,
                    approved_restart_at=stopped,
                )
                when = stopped + timedelta(seconds=1)
                self.assertEqual(extension_reason(original, session, when), reason)
                with patch("consultations.service.server_now", return_value=when):
                    with self.assertRaises(CapacityError) as blocked:
                        request_extension(self.customer, self.reservation.pk, uuid4(), 15)
                self.assertEqual(blocked.exception.code, "extension_pending")
                transaction.set_rollback(True)

    def test_extension_request_post_end_boundary_matrix(self):
        from uuid import uuid4

        from django.conf import settings
        from django.db import transaction

        from consultations.service import end, request_extension, review_extension, start
        from scheduling.capacity import CapacityError

        self.assertEqual(self.pay(self.client_as(self.customer)).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        stopped = session.started_at + timedelta(minutes=1)
        with patch("consultations.service.server_now", return_value=stopped):
            end(self.customer, self.reservation.pk)
        identifier = self.reservation.pk
        for elapsed in (0, 60, 120, 180, 240, 299):
            with self.subTest(seconds=elapsed), transaction.atomic():
                with patch("consultations.service.server_now", return_value=stopped + timedelta(seconds=elapsed)):
                    _, extension, created = request_extension(self.customer, identifier, uuid4(), 15)
                self.assertTrue(created)
                with patch("consultations.service.server_now", return_value=extension.response_deadline):
                    with self.assertRaises(CapacityError) as expired:
                        review_extension(self.reservation.lawyer, identifier, extension.pk, "available")
                self.assertEqual(expired.exception.code, "extension_expired")
                transaction.set_rollback(True)
        changed = settings.CONSULTATION_EXTENSION_POLICY | {"after_end": 6}
        with override_settings(CONSULTATION_EXTENSION_POLICY=changed), patch(
            "consultations.service.server_now", return_value=stopped + timedelta(minutes=5),
        ):
            _, _, created = request_extension(self.customer, identifier, uuid4(), 15)
        self.assertTrue(created)

    def test_extension_reapproval_releases_old_hold_and_binds_payment(self):
        from datetime import datetime
        from uuid import uuid4

        from consultations.models import Extension
        from consultations.service import start
        from scheduling.capacity import CapacityError, claim

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        owner = self.client_as(self.customer)
        lawyer = self.client_as(self.reservation.lawyer)
        self.assertEqual(self.pay(owner).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        deadline = session.deadline
        root = f"/api/v1/consultations/{self.reservation.pk}/"

        def post(client, when, suffix, data, **headers):
            with patch("consultations.service.server_now", return_value=when), patch(
                "payments.service.server_now", return_value=when,
            ):
                return client.post(root + suffix, data, content_type="application/json", **headers)

        opening = deadline - timedelta(minutes=5)
        key = str(uuid4())
        self.assertEqual(post(owner, opening - timedelta(microseconds=1), "extensions/",
                              {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=key).json()["code"], "extension_too_early")
        request = post(owner, opening, "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=key)
        self.assertEqual(request.status_code, 201)
        self.assertEqual(datetime.fromisoformat(request.json()["responseDeadline"]), deadline)
        extension_id = request.json()["id"]
        review = f"extensions/{extension_id}/review/"
        payment = f"extensions/{extension_id}/simulated-payment/"
        at = opening + timedelta(minutes=1)
        self.assertEqual(post(lawyer, at, review, {"action": "available"}).status_code, 200)
        approved = post(lawyer, at, review, {"action": "approve"}).json()
        self.assertEqual(datetime.fromisoformat(approved["paymentDeadline"]), deadline)
        actual_end = at + timedelta(minutes=1)
        self.assertEqual(post(owner, actual_end, "end/", {}).status_code, 200)
        original = Reservation.objects.get(pk=approved["approvalId"])
        self.assertEqual(original.state, Reservation.State.EXPIRED)
        self.assertEqual(post(owner, actual_end, payment, {"outcome": "approved"}).json()["code"],
                         "extension_hold_mismatch")
        self.assertEqual(post(owner, actual_end, "extensions/", {"minutes": 15},
                              HTTP_IDEMPOTENCY_KEY=str(uuid4())).json()["code"], "extension_pending")
        self.assertEqual(post(lawyer, actual_end, review, {
            "action": "approve", "restartAt": (actual_end + timedelta(minutes=30, seconds=1)).isoformat(),
        }).json()["code"], "restart_too_late")
        restart = actual_end + timedelta(minutes=2)
        WorkWindow.objects.create(lawyer=self.reservation.lawyer, mode="scheduled",
                                  slot=Range(restart, restart + timedelta(minutes=15), "[)"))
        barrier = Barrier(3)

        def compete(action):
            try:
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                barrier.wait(timeout=10)
                return pid, action()
            finally:
                connections.close_all()

        def reserve():
            try:
                with patch("scheduling.capacity.server_now", return_value=actual_end):
                    claim(self.other, self.reservation.lawyer_id, restart, restart + timedelta(minutes=15))
            except CapacityError as error:
                return error.code
            return "booked"

        def approve(at):
            return self.client_as(self.reservation.lawyer).post(root + review, {
                "action": "approve", "restartAt": at.isoformat(),
            }, content_type="application/json")

        def pay_stale():
            return self.client_as(self.customer).post(root + payment, {
                "outcome": "approved", "approvalId": approved["approvalId"],
            }, content_type="application/json")

        with patch("consultations.service.server_now", return_value=actual_end), patch(
            "payments.service.server_now", return_value=actual_end,
        ), ThreadPoolExecutor(max_workers=3) as pool:
            jobs = [pool.submit(compete, action) for action in (lambda: approve(restart), pay_stale, reserve)]
            (one, new_approval), (two, stale), (three, booked) = [job.result(timeout=15) for job in jobs]
        self.assertEqual(len({one, two, three}), 3)
        self.assertEqual(stale.status_code, 409)
        self.assertNotEqual(new_approval.status_code == 200, booked == "booked")
        if booked == "booked":
            restart += timedelta(minutes=15)
            new_approval = post(lawyer, actual_end, review, {
                "action": "approve", "restartAt": restart.isoformat(),
            })
        self.assertEqual(new_approval.status_code, 200, new_approval.json())
        payment_cutoff = min(actual_end + timedelta(minutes=5), restart)
        self.assertEqual(datetime.fromisoformat(new_approval.json()["paymentDeadline"]), payment_cutoff)
        self.assertEqual(Extension.objects.get(pk=extension_id).previous_hold_id, original.pk)
        self.assertEqual(post(lawyer, actual_end, review, {
            "action": "approve", "restartAt": restart.isoformat(),
        }).status_code, 409)
        self.assertEqual(post(owner, actual_end, payment, {
            "outcome": "approved", "approvalId": approved["approvalId"],
        }).json()["code"], "extension_approval_changed")
        current_payment = {"outcome": "approved", "approvalId": new_approval.json()["approvalId"]}
        self.assertEqual(post(owner, payment_cutoff, payment, current_payment).json()["code"], "extension_not_payable")
        paid = post(owner, payment_cutoff - timedelta(seconds=1), payment, current_payment)
        self.assertEqual(paid.status_code, 201, paid.json())
        self.assertEqual(owner.get(root + payment).json(), paid.json())
        self.assertEqual(session.events.get(code="session_ended").at, actual_end)
        resumed_end = restart + timedelta(minutes=15)
        later = post(owner, resumed_end, "extensions/", {"minutes": 15}, HTTP_IDEMPOTENCY_KEY=str(uuid4()))
        self.assertEqual(later.status_code, 201)
        later_review = f"extensions/{later.json()['id']}/review/"
        self.assertEqual(post(lawyer, resumed_end, later_review, {"action": "available"}).status_code, 200)
        after_original_limit = max(resumed_end, actual_end + timedelta(minutes=30)) + timedelta(seconds=1)
        self.assertEqual(post(lawyer, resumed_end, later_review, {
            "action": "approve", "restartAt": after_original_limit.isoformat(),
        }).json()["code"], "restart_too_late")


    def _assert_payment_rechecks_committed_change(self, change, expected_code):
        from threading import Event
        from uuid import uuid4

        from django.db import transaction

        from consultations.models import Session
        from consultations.service import end, request_extension, review_extension, start
        from qualification.models import Application
        from scheduling.capacity import CapacityError, claim, lock_lawyer

        from .models import ExtensionSettlement
        from .service import simulate_extension

        self.quote.duration_minutes = 30
        self.quote.save(update_fields=["duration_minutes"])
        self.assertEqual(self.pay(self.client_as(self.customer)).status_code, 201)
        session = start(self.customer, self.reservation.pk)
        prior = session.deadline
        lawyer = self.reservation.lawyer
        with patch("consultations.service.server_now", return_value=prior - timedelta(minutes=5)):
            _, extension, _ = request_extension(self.customer, self.reservation.pk, uuid4(), 15)
            review_extension(lawyer, self.reservation.pk, extension.pk, "available")
            review_extension(lawyer, self.reservation.pk, extension.pk, "approve")
        extension.refresh_from_db()
        started = Event()
        worker_pid = []

        def pay():
            try:
                connection.ensure_connection()
                worker_pid.append(connection.connection.info.backend_pid)
                started.set()
                simulate_extension(self.customer, self.reservation.pk, extension.pk, "approved")
            finally:
                connections.close_all()

        payment_time = extension.payment_deadline if change == "replacement" else prior - timedelta(minutes=4)
        with patch("payments.service.server_now", return_value=payment_time):
            with ThreadPoolExecutor(max_workers=1) as pool:
                with transaction.atomic():
                    lock_lawyer(lawyer.pk)
                    future = pool.submit(pay)
                    self.assertTrue(started.wait(timeout=10))
                    self.assertNotEqual(worker_pid[0], connection.connection.info.backend_pid)
                    if change == "end":
                        end(self.customer, self.reservation.pk)
                    elif change == "qualification":
                        Application.objects.filter(user=lawyer).update(license_status="suspended")
                    else:
                        slot = extension.capacity_hold.slot
                        WorkWindow.objects.create(lawyer=lawyer, mode="scheduled", slot=slot)
                        with patch("scheduling.capacity.server_now", return_value=payment_time):
                            replacement, created = claim(
                                self.other, lawyer.pk, slot.lower, slot.upper,
                            )
                        self.assertTrue(created)
                        self.assertEqual(replacement.slot, slot)
                with self.assertRaises(CapacityError) as rejected:
                    future.result(timeout=10)
        self.assertEqual(rejected.exception.code, expected_code)
        self.assertFalse(ExtensionSettlement.objects.exists())
        self.assertEqual(Session.objects.get(pk=self.reservation.pk).deadline, prior)
        self.assertEqual(self.client_as(self.customer).get(
            f"/api/v1/consultations/{self.reservation.pk}/extensions/{extension.pk}/simulated-payment/"
        ).status_code, 404)

    def test_payment_racing_manual_end_cannot_move_hold(self):
        self._assert_payment_rechecks_committed_change("end", "extension_hold_mismatch")

    def test_payment_racing_qualification_change_rechecks_license(self):
        self._assert_payment_rechecks_committed_change("qualification", "lawyer_unavailable")

    def test_payment_racing_expiry_and_replacement_cannot_consume_capacity(self):
        self._assert_payment_rechecks_committed_change("replacement", "extension_hold_mismatch")

    def test_missing_tariff_basis_and_fractional_price_fail_closed(self):
        from .pricing import extension_price
        from scheduling.capacity import CapacityError

        with self.assertRaises(CapacityError) as missing:
            extension_price(self.reservation, 15)
        self.assertEqual(missing.exception.code, "tariff_unavailable")
        self.quote.duration_minutes = 30
        self.quote.amount_toman = 11
        self.quote.save(update_fields=["duration_minutes", "amount_toman"])
        with self.assertRaises(CapacityError) as fractional:
            extension_price(self.reservation, 15)
        self.assertEqual(fractional.exception.code, "rounding_policy_required")
        from .amounts import MAX_AMOUNT

        self.quote.amount_toman = MAX_AMOUNT
        self.quote.save(update_fields=["amount_toman"])
        self.assertEqual(extension_price(self.reservation, 30)[1], MAX_AMOUNT)
        self.quote.duration_minutes = 15
        self.quote.save(update_fields=["duration_minutes"])
        with self.assertRaises(CapacityError) as overflow:
            extension_price(self.reservation, 30)
        self.assertEqual(overflow.exception.code, "amount_out_of_range")
