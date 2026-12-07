from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

from django.contrib.sessions.models import Session
from django.db import connections
from django.test import Client, TransactionTestCase
from django.utils import timezone

from identity.models import User


class PrototypeTests(TransactionTestCase):
    def setUp(self):
        self.customer = self.account("demo-customer", User.Role.CUSTOMER)
        self.other = self.account("demo-other", User.Role.CUSTOMER)
        self.lawyer = self.account("demo-lawyer", User.Role.LAWYER)
        self.admin = self.account("demo-manager", User.Role.MANAGEMENT)
        self.path = "/api/v1/reservations/"
        self.start = timezone.now() + timedelta(days=1)

    def account(self, username, role):
        return User.objects.create_user(username=username, password="synthetic-only-b12", role=role)

    def client_for(self, user):
        client = Client()
        client.force_login(user)
        return client

    def booking(self, client, start):
        return client.post(self.path, {"lawyer":str(self.lawyer.pk), "start":start.isoformat(),
                                       "end":(start + timedelta(hours=1)).isoformat()},
                           content_type="application/json")

    def test_ownership_timezone_and_role_changes(self):
        owner = self.client_for(self.customer)
        created = self.booking(owner, self.start)
        self.assertEqual(created.status_code, 201)
        self.assertTrue(created.json()["start"].endswith("+03:30"))
        path = self.path + created.json()["id"] + "/"
        other = self.client_for(self.other)
        self.assertEqual(other.get(path).status_code, 404)
        self.assertEqual(other.patch(path, {"note":"synthetic"}, content_type="application/json").status_code, 404)
        self.assertEqual(self.client_for(self.lawyer).get(path).status_code, 200)
        unassigned = self.account("demo-unassigned-lawyer", User.Role.LAWYER)
        self.assertEqual(self.client_for(unassigned).get(path).status_code, 404)
        self.assertEqual(self.client_for(self.admin).get(path).status_code, 403)
        self.assertEqual(owner.patch(path, {"role":"management", "note":"synthetic"},
                                     content_type="application/json").status_code, 400)
        self.assertEqual(owner.patch(path, {"note":"synthetic"}, content_type="application/json").status_code, 200)
        self.assertEqual(self.booking(owner, self.start + timedelta(hours=1)).status_code, 201)

    def test_independent_concurrent_connections(self):
        gate = Barrier(2)

        def reserve(user):
            try:
                client = self.client_for(user)
                gate.wait(timeout=10)
                return self.booking(client, self.start).status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = sorted(pool.map(reserve, [self.customer, self.other]))
        self.assertEqual(outcomes, [201, 409])

    def test_session_login_csrf_expiry_and_revocation(self):
        client = Client(enforce_csrf_checks=True)
        session_url = "/api/v1/session/"
        body = {"username":self.customer.username, "password":"synthetic-only-b12"}
        self.assertEqual(client.post(session_url, body, content_type="application/json").status_code, 403)
        token = client.get(session_url).json()["csrfToken"]
        login = client.post(session_url, body, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(login.status_code, 200)
        key = client.cookies["sessionid"].value
        Session.objects.filter(session_key=key).update(expire_date=timezone.now() - timedelta(seconds=1))
        self.assertFalse(client.get(session_url).json()["authenticated"])
        token = client.get(session_url).json()["csrfToken"]
        login = client.post(session_url, body, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(login.status_code, 200)
        key = client.cookies["sessionid"].value
        self.assertEqual(client.delete(session_url, HTTP_X_CSRFTOKEN=login.json()["csrfToken"]).status_code, 200)
        self.assertFalse(Session.objects.filter(session_key=key).exists())
        self.assertFalse(client.get(session_url).json()["authenticated"])
