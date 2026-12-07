from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from unittest.mock import patch

import psycopg
from django.db import OperationalError
from .models import Reservation
from threading import Barrier

from django.contrib.sessions.models import Session
from django.db import connection, connections
from django.test import Client, TransactionTestCase
from django.utils import timezone

from identity.models import User
from qualification.fixtures import qualified_lawyer


class PrototypeTests(TransactionTestCase):
    def setUp(self):
        self.customer = self.account("demo-customer", User.Role.CUSTOMER)
        self.other = self.account("demo-other", User.Role.CUSTOMER)
        self.lawyer = self.account("demo-lawyer", User.Role.LAWYER)
        qualified_lawyer(self.lawyer)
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

    def submit(self, client, start, end):
        return client.post(self.path, {"lawyer":str(self.lawyer.pk), "start":start.isoformat(),
                                      "end":end.isoformat()}, content_type="application/json")

    def test_six_parallel_connections(self):
        accounts = [self.account(f"synthetic-race-{index}", User.Role.CUSTOMER) for index in range(6)]
        gate = Barrier(len(accounts))
        def reserve(user):
            try:
                client = self.client_for(user)
                with connection.cursor() as cursor:
                    cursor.execute("select pg_backend_pid()")
                    pid = cursor.fetchone()[0]
                gate.wait(timeout=15)
                return pid, self.booking(client, self.start).status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=6) as pool:
            outcomes = list(pool.map(reserve, accounts))
        statuses = sorted(status for pid,status in outcomes)
        self.assertEqual(len({pid for pid,status in outcomes}), 6)
        self.assertEqual(statuses, [201,409,409,409,409,409])
        self.assertEqual(Reservation.objects.count(), 1)
        print("six distinct PostgreSQL connections:", statuses)

    def test_interval_matrix_and_utc(self):
        client = self.client_for(self.customer)
        start = self.start
        hour = timedelta(hours=1)
        half = hour/2
        codes = [self.submit(client, start+a, start+b).status_code for a,b in
                 [(hour*0,hour),(half,hour+half),(hour*0,hour),(hour,hour*2),(hour*3,hour*3),
                  (hour*4,hour*3),(-timedelta(days=2),-timedelta(days=1, hours=12))]]
        self.assertEqual(codes,[201,409,409,201,400,400,400])
        self.assertEqual(Reservation.objects.count(),2)
        self.assertEqual(Reservation.objects.order_by("slot").first().slot.lower.utcoffset(), timedelta())
        print("interval matrix:",codes)

    def test_session_rotation_and_unsafe_request_csrf(self):
        client=Client(enforce_csrf_checks=True)
        session=client.session
        session["fixture"]="synthetic"
        session.save()
        old=session.session_key
        url="/api/v1/session/"
        token=client.get(url).json()["csrfToken"]
        login=client.post(url,{"username":self.customer.username,"password":"synthetic-only-b12"},
                          content_type="application/json",HTTP_X_CSRFTOKEN=token)
        self.assertEqual(login.status_code,200)
        self.assertNotEqual(old,client.cookies["sessionid"].value)
        self.assertFalse(Session.objects.filter(session_key=old).exists())
        self.assertEqual(self.booking(client,self.start).status_code,403)
        self.assertEqual(client.delete(url).status_code,403)
        self.assertTrue(client.get(url).json()["authenticated"])
        self.assertEqual(client.get(self.path).status_code,405)
        print("rotation, reservation and logout CSRF, absent list: passed")

    def test_transient_database_failures_roll_back_without_retry(self):
        client = self.client_for(self.customer)
        insert = Reservation.objects.create
        for kind in (psycopg.errors.DeadlockDetected, psycopg.errors.SerializationFailure,
                     psycopg.errors.LockNotAvailable, psycopg.errors.ConnectionFailure):
            with self.subTest(kind=kind):
                def fail(**args):
                    insert(**args)
                    raise OperationalError("synthetic transaction interruption") from kind("synthetic")
                with patch.object(Reservation.objects, "create", side_effect=fail) as attempt:
                    response = self.booking(client, self.start)
                self.assertEqual(response.status_code, 503)
                self.assertEqual(response.json()["code"], "temporarily_unavailable")
                self.assertEqual(response.json()["correlationId"], response["X-Correlation-ID"])
                self.assertEqual(attempt.call_count, 1)
                self.assertFalse(Reservation.objects.exists())
        self.assertEqual(self.booking(client, self.start).status_code, 201)
