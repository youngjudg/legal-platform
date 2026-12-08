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
