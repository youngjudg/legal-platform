from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.contrib.sessions.models import Session
from django.db import connections
from django.test import Client, TransactionTestCase, override_settings
from django.utils.timezone import now

from identity.models import User
from qualification.fixtures import qualified_lawyer

from .models import Round
from .policy import online

ROOT = "/api/v1/representation/requests/"


@override_settings(REPRESENTATION_SYNTHETIC_ENABLED=True,
                   REPRESENTATION_SYNTHETIC_TARIFFS={"synthetic":{"version":"test", "amount":10000000}})
class RepresentationTests(TransactionTestCase):
    def setUp(self):
        self.customer = User.objects.create_user(username="synthetic_owner", first_name="Synthetic")
        self.client.force_login(self.customer)
        self.lawyers = [
            User.objects.create_user(username=f"synthetic_lawyer_{index}", role=User.Role.LAWYER)
            for index in range(2)
        ]
        for lawyer in self.lawyers:
            qualified_lawyer(lawyer)

    def json_post(self, client, url, data, key=None):
        return client.post(url, data, content_type="application/json",
                           HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))

    def request(self, method="public"):
        response = self.json_post(self.client, ROOT, {
            "method":method, "subject":"synthetic", "caseType":"civil", "caseStage":"initial",
            "province":"fixture", "district":"fixture", "summary":"private-marker", "scope":"synthetic",
            "opposingParty":"counterparty-marker", "caseNumber":"number-marker",
        })
        self.assertEqual(response.status_code, 201)
        url = ROOT + response.json()["id"] + "/"
        self.assertEqual(self.do(self.client, url, "submit").status_code, 200)
        return url

    def do(self, client, url, action, **data):
        return self.json_post(client, url + "commands/", {"action":action, **data})

    def lawyer_client(self, lawyer):
        client = Client()
        client.force_login(lawyer)
        return client

    def test_public_privacy_concurrent_first_winner_and_conflict_release(self):
        url = self.request()
        opened = self.do(self.client, url, "dispatch", amount="10000000", tariffVersion="test")
        self.assertEqual(opened.status_code, 200)
        round_id = opened.json()["round"]
        for lawyer in self.lawyers:
            detail = self.lawyer_client(lawyer).get(url)
            self.assertEqual(detail.status_code, 200)
            for secret in (b"private-marker", b"counterparty-marker", b"number-marker", b"customerName"):
                self.assertNotIn(secret, detail.content)
        barrier = Barrier(2)

        def accept(lawyer):
            try:
                client = self.lawyer_client(lawyer)
                barrier.wait(timeout=10)
                return lawyer, self.do(client, url, "accept", round=round_id).status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(accept, self.lawyers))
        self.assertEqual(sorted(status for _, status in outcomes), [200, 409])
        winner = next(lawyer for lawyer, status in outcomes if status == 200)
        client = self.lawyer_client(winner)
        self.assertIn(b"counterparty-marker", client.get(url).content)
        self.assertEqual(self.do(client, url, "conflict", round=round_id, decision="conflict").json()["state"], "released")
        self.assertEqual(client.get(url).status_code, 404)
        self.assertEqual(Round.objects.count(), 1)

    def test_round_amounts_consent_revocation_and_exact_expiry(self):
        url = self.request()
        self.assertEqual(self.client.get(url+"pricing/").json()["amounts"],
                         [str(n * 1000000) for n in range(10,16)])
        self.assertEqual(self.do(self.client, url, "dispatch").status_code, 409)
        self.assertEqual(self.do(self.client, url, "dispatch", amount="10000000", tariffVersion="test").status_code, 200)
        self.assertEqual(self.do(self.client, url, "authorize", amount="11000000").status_code, 200)
        for stage in range(1,6):
            current = Round.objects.latest("number")
            with patch("representation.service.now", return_value=current.deadline):
                lawyer = self.lawyer_client(self.lawyers[0])
                self.assertEqual(self.do(lawyer, url, "accept", round=str(current.pk)).status_code, 409)
                if stage == 1:
                    result = self.do(self.client, url, "dispatch")
                    self.assertEqual(self.do(self.client, url, "revoke").status_code, 200)
                else:
                    self.assertEqual(self.do(self.client, url, "dispatch").status_code, 409)
                    result = self.do(self.client, url, "dispatch", amount=str((10 + stage) * 1000000),
                                     tariffVersion="test")
                self.assertEqual(result.status_code, 200, result.json())
                self.assertEqual(result.json()["amount"], str((10+stage)*1000000))
        with patch("representation.service.now", return_value=Round.objects.latest("number").deadline):
            self.assertEqual(self.do(self.client, url, "dispatch").json()["code"], "round_limit")

    def test_direct_single_invitation_cancel_and_replay(self):
        url = self.request("direct")
        operation = uuid4()
        payload = {"action":"dispatch", "lawyer":str(self.lawyers[0].pk)}
        point = now()
        with patch("representation.service.now", return_value=point):
            first = self.json_post(self.client, url+"commands/", payload, operation)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(Round.objects.get().deadline, point + timedelta(hours=24))
        self.assertEqual(first.json(), self.json_post(self.client, url+"commands/", payload, operation).json())
        self.assertEqual(self.do(self.client, url, "dispatch", lawyer=str(self.lawyers[1].pk)).status_code, 409)
        self.assertEqual(self.do(self.client, url, "cancel", round=first.json()["round"]).status_code, 200)
        self.assertEqual(self.do(self.client, url, "dispatch", lawyer=str(self.lawyers[1].pk)).status_code, 200)

    def test_presence_session_and_filter_validation(self):
        url = self.request("direct")
        client = self.lawyer_client(self.lawyers[0])
        self.assertEqual(self.json_post(client, "/api/v1/service-presence/", {"services":["representation"]}).status_code, 200)
        self.assertTrue(online(self.lawyers[0], "representation"))
        self.assertFalse(online(self.lawyers[0], "consultation"))
        response = self.json_post(self.client, url+"lawyers/", {"online":True})
        self.assertEqual(len(response.json()["filters"]), 8)
        self.assertEqual(len(response.json()["lawyers"]), 1)
        self.assertEqual(self.json_post(self.client, url+"lawyers/", {"lowest":True,"highest":True}).status_code, 400)
        Session.objects.filter(session_key=client.session.session_key).update(expire_date=now()-timedelta(seconds=1))
        self.assertFalse(online(self.lawyers[0], "representation"))
        with override_settings(REPRESENTATION_SYNTHETIC_TARIFFS={}):
            self.assertEqual(self.json_post(self.client, url+"lawyers/", {"lowest":True}).status_code, 503)
        self.assertEqual(self.lawyer_client(self.lawyers[1]).get(url).status_code, 404)
