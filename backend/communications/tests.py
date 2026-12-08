from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from django.db import connection, connections
from django.test import Client, TransactionTestCase, override_settings
from django.utils.timezone import now
from psycopg.types.range import Range

from consultations.models import Session
from documents.models import Document, Version
from documents.service import update_synthetic_grant
from identity.models import User
from qualification.fixtures import qualified_lawyer
from scheduling.models import Reservation

from .models import Message, Notice


@override_settings(MESSAGING_SYNTHETIC_ENABLED=True)
class MessagingTests(TransactionTestCase):
    def setUp(self):
        self.customer = User.objects.create_user(username="synthetic_customer")
        self.lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        self.qualification = qualified_lawyer(self.lawyer)
        moment = now()
        self.reservation = Reservation.objects.create(
            customer=self.customer, lawyer=self.lawyer, mode="immediate",
            slot=Range(moment, moment + timedelta(minutes=30), "[)"),
        )
        self.session = Session.objects.create(reservation=self.reservation, scheduled_at=moment,
                                              started_at=moment, deadline=moment + timedelta(minutes=30))
        self.url = f"/api/v1/consultations/{self.reservation.pk}/messages/"
        self.client.force_login(self.customer)

    def send(self, operation=None, **fields):
        return self.client.post(self.url, {"operation": str(operation or uuid4()), "text": "synthetic", **fields},
                                content_type="application/json")

    def test_retry_history_and_recipient_acknowledgement(self):
        key = uuid4()
        first = self.send(key, text="<b>synthetic</b>")
        self.assertEqual(first.status_code, 201)
        payload = first.json()
        self.assertEqual(payload["text"], "<b>synthetic</b>")
        self.assertIsNone(payload["deliveredAt"])
        self.assertIsNone(payload["readAt"])
        self.assertEqual(self.send(key, text=payload["text"]).json(), payload)
        self.assertEqual(self.send(key, text="different").status_code, 409)
        self.assertEqual(self.send(senderId=str(self.lawyer.pk)).status_code, 400)
        self.assertEqual(self.client.get(self.url + "?after=1").json()["messages"], [])
        self.assertEqual(self.client.get(self.url).json()["messages"], [payload])
        self.assertEqual(self.client.get("/api/v1/notices/").json(), [])
        ack = self.url + payload["id"] + "/ack/"
        self.assertEqual(self.client.post(ack, {"action":"read"}, content_type="application/json").status_code, 404)
        self.client.force_login(self.lawyer)
        notice = self.client.get("/api/v1/notices/").json()
        self.assertEqual([item["code"] for item in notice], ["message_received"])
        self.assertNotIn("synthetic", str(notice))
        delivered = self.client.post(ack, {"action":"received"}, content_type="application/json").json()
        self.assertIsNotNone(delivered["deliveredAt"])
        self.assertIsNone(delivered["readAt"])
        self.assertIsNotNone(self.client.post(ack, {"action":"read"}, content_type="application/json").json()["readAt"])

    def test_actor_session_and_qualification_gates(self):
        for role in (User.Role.CUSTOMER, User.Role.LAWYER, User.Role.MANAGEMENT):
            other = User.objects.create_user(username=f"other_{role}", role=role)
            self.client.force_login(other)
            self.assertIn(self.client.get(self.url).status_code, (403, 404))
        self.client.force_login(self.customer)
        self.qualification.license_status = "suspended"
        self.qualification.save(update_fields=["license_status"])
        self.assertEqual(self.send().json()["code"], "lawyer_unavailable")
        self.qualification.license_status = "active"
        self.qualification.save(update_fields=["license_status"])
        self.session.deadline = now()
        self.session.save(update_fields=["deadline"])
        self.assertEqual(self.client.get(self.url).json()["code"], "conversation_unavailable")

    @override_settings(DOCUMENT_SYNTHETIC_DOWNLOADS=True)
    def test_attachment_uses_existing_version_grant(self):
        document = Document.objects.create(owner=self.customer, classification="consultation")
        version = document.versions.create(number=1, media_type="application/pdf", size=1, digest="a"*64,
                                           structural_valid=True, security=Version.Security.SYNTHETIC_CLEAR)
        self.assertEqual(self.send(attachment=str(version.pk)).status_code, 409)
        update_synthetic_grant(self.customer, document.pk, 1, self.lawyer)
        self.assertEqual(self.send(attachment=str(version.pk)).json()["attachment"]["version"], 1)
        update_synthetic_grant(self.customer, document.pk, 1, self.lawyer, revoke=True)
        self.assertIsNone(self.client.get(self.url).json()["messages"][0]["attachment"])

    def test_rollback_and_concurrent_sequence(self):
        self.client.raise_request_exception = False
        with patch("communications.service.publish", side_effect=RuntimeError("synthetic-secret")):
            failed = self.send()
        self.assertEqual(failed.status_code, 500)
        self.assertNotIn(b"synthetic-secret", failed.content)
        self.assertFalse(Message.objects.exists())
        self.assertFalse(Notice.objects.exists())
        gate = Barrier(2)

        def post():
            try:
                client = Client()
                client.force_login(self.customer)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                result = client.post(self.url, {"operation":str(uuid4()), "text":"synthetic"},
                                     content_type="application/json")
                return pid, result.status_code, result.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(post) for _ in range(2)]
            results = [job.result(timeout=15) for job in jobs]
        self.assertEqual(len({pid for pid, _, _ in results}), 2)
        self.assertEqual({status for _, status, _ in results}, {201})
        self.assertEqual({item["sequence"] for _, _, item in results}, {1, 2})

    @override_settings(MESSAGING_SEND_PER_MINUTE=1, MESSAGING_MAX_CHARS=9)
    def test_limits_and_disabled_switch(self):
        self.assertEqual(self.send(text="a"*10).status_code, 400)
        self.assertEqual(self.send().status_code, 201)
        self.assertEqual(self.send().status_code, 429)
        with override_settings(MESSAGING_SYNTHETIC_ENABLED=False):
            self.assertEqual(self.client.get(self.url).status_code, 404)
