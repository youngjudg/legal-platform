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

    def test_opportunities_filter_before_paging(self):
        from .models import Request

        point = now()
        for index in range(104):
            item = Request.objects.create(owner=self.customer, operation=uuid4(), method="public",
                                          details={}, filters={"online": index < 101}, submitted_at=point)
            Round.objects.create(request=item, number=1, operation=uuid4(), input={},
                                 deadline=point + timedelta(minutes=index+1))
        client = self.lawyer_client(self.lawyers[0])
        root = "/api/v1/representation/opportunities/"
        first = client.get(root + "?limit=2").json()
        self.assertEqual(len(first["requests"]), 2)
        second = client.get(root, {"limit":2, "cursor":first["nextCursor"]}).json()
        self.assertEqual(len(second["requests"]), 1)
        self.assertIsNone(second["nextCursor"])
        self.assertFalse({x["id"] for x in first["requests"]} & {x["id"] for x in second["requests"]})
        from qualification.models import Application
        Application.objects.filter(user=self.lawyers[0]).update(license_status="suspended")
        self.assertEqual(client.get(root, {"cursor":first["nextCursor"]}).status_code, 409)

    def test_api_response_contract(self):
        import json
        from pathlib import Path
        from jsonschema import Draft202012Validator

        spec = json.loads((Path(__file__).resolve().parents[1] / "openapi.yaml").read_text())
        url = self.request()
        path = ROOT + "{identifier}/"
        for endpoint, method, response in (
            (path, "get", self.client.get(url)),
            (path+"pricing/", "get", self.client.get(url+"pricing/")),
            (path+"lawyers/", "post", self.json_post(self.client, url+"lawyers/", {})),
            (path+"commands/", "post", self.do(self.client, url, "dispatch", amount="10000000", tariffVersion="test")),
            ("/api/v1/representation/opportunities/", "get", self.lawyer_client(self.lawyers[0]).get(
                "/api/v1/representation/opportunities/")),
            (path, "get", self.lawyer_client(self.lawyers[0]).get(url)),
        ):
            self.assertEqual(response.status_code, 200, response.content)
            schema = spec["paths"][endpoint][method]["responses"]["200"]["content"]["application/json"]["schema"]
            Draft202012Validator({**schema, "components":spec["components"]},
                                 format_checker=Draft202012Validator.FORMAT_CHECKER).validate(response.json())

    def test_customer_filters_and_daily_rotation(self):
        from .models import Request

        url = self.request()
        profiles = {str(self.lawyers[0].pk):{"province":"fixture","district":"fixture","gender":"woman","in_person":True},
                    str(self.lawyers[1].pk):{"province":"fixture","district":"other","gender":"man","in_person":False}}
        with override_settings(REPRESENTATION_SYNTHETIC_PROFILES=profiles):
            for filters, expected in (({"province":True}, 2), ({"district":True},1), ({"gender":"woman"},1),
                                      ({"in_person":True},1), ({"district":True,"gender":"man"},0),
                                      ({"lowest":True},2), ({"highest":True},2)):
                with self.subTest(filters=filters):
                    response = self.json_post(self.client, url+"lawyers/", filters).json()
                    self.assertEqual(len(response["lawyers"]), expected)
                    if filters.get("lowest") or filters.get("highest"):
                        self.assertEqual({row["amount"] for row in response["lawyers"]}, {"10000000"})
            from .service import directory
            item = Request.objects.get(pk=url.split("/")[-2])
            point = now()
            winners = {directory(item, {}, point+timedelta(days=n))[0]["lawyer"] for n in range(32)}
            self.assertEqual(winners, {str(lawyer.pk) for lawyer in self.lawyers})
            with patch("representation.service.badge_eligible", side_effect=lambda app: app.user_id==self.lawyers[1].pk):
                self.assertEqual(directory(item, {}, point)[0]["lawyer"], str(self.lawyers[1].pk))
                self.assertEqual(len(directory(item, {"blue":True}, point)), 1)

    def test_acceptance_races_with_withdrawal(self):
        from django.db import connection

        url = self.request()
        opened = self.do(self.client, url, "dispatch", amount="10000000", tariffVersion="test").json()
        barrier = Barrier(2)

        def compete(actor, action):
            try:
                client = self.lawyer_client(actor)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                barrier.wait(timeout=10)
                return pid, self.do(client, url, action, round=opened["round"]).status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(compete, actor, action) for actor, action in
                    ((self.customer, "cancel"), (self.lawyers[0], "accept"))]
            outcomes = [job.result(timeout=15) for job in jobs]
        self.assertEqual(len({pid for pid, _ in outcomes}), 2)
        self.assertEqual(sorted(status for _, status in outcomes), [200,409])
        self.assertEqual(Round.objects.get().state, "cancelled" if outcomes[0][1] == 200 else "selected")

    def test_expired_acceptance_races_with_new_price_round(self):
        from django.db import connection

        url = self.request()
        opened = self.do(self.client, url, "dispatch", amount="10000000", tariffVersion="test").json()
        cutoff = Round.objects.get().deadline
        gate = Barrier(2)

        def compete(actor, action, fields):
            try:
                client = self.lawyer_client(actor)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                return pid, self.do(client, url, action, **fields)
            finally:
                connections.close_all()

        with patch("representation.service.now", return_value=cutoff), ThreadPoolExecutor(max_workers=2) as pool:
            accept = pool.submit(compete, self.lawyers[0], "accept", {"round":opened["round"]})
            increase = pool.submit(compete, self.customer, "dispatch", {"amount":"11000000","tariffVersion":"test"})
            (first, denied), (second, priced) = accept.result(timeout=15), increase.result(timeout=15)
        self.assertNotEqual(first, second)
        self.assertEqual((denied.status_code, priced.status_code), (409, 200))
        self.assertEqual(list(Round.objects.order_by("number").values_list("state","amount")),
                         [("expired",10000000),("open",11000000)])

    def test_private_request_requires_owner_or_current_invitation(self):
        from qualification.models import Application

        url = self.request("direct")
        for role in (User.Role.CUSTOMER, User.Role.MANAGEMENT):
            other = User.objects.create_user(username=f"synthetic_other_{role}", role=role)
            client = self.lawyer_client(other)
            self.assertIn(client.get(url).status_code, (403,404))
        self.assertIn(Client().get(url).status_code, (401,403))
        opened = self.do(self.client, url, "dispatch", lawyer=str(self.lawyers[0].pk)).json()
        selected = self.lawyer_client(self.lawyers[0])
        self.assertEqual(self.do(self.lawyer_client(self.lawyers[1]), url, "accept", round=opened["round"]).status_code, 409)
        self.assertEqual(self.do(selected, url, "accept", round=str(uuid4())).status_code, 409)
        self.assertEqual(self.do(selected, url, "accept", round=opened["round"], actor=str(self.customer.pk)).status_code, 400)
        Application.objects.filter(user=self.lawyers[0]).update(license_status="suspended")
        self.assertEqual(selected.get(url).status_code, 404)
        self.assertEqual(self.do(selected, url, "accept", round=opened["round"]).status_code, 409)
        self.assertEqual(Round.objects.get().state, "open")
