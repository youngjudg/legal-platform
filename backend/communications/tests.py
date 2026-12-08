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

    def test_expiry_reconciliation_races_recovery_and_replays(self):
        from django.core.management import call_command

        from consultations.models import Extension

        Extension.objects.create(session=self.session, request_key=uuid4(), minutes=15, state=Extension.State.WAITING,
                                 response_deadline=now() - timedelta(seconds=1))
        self.session.deadline = now() - timedelta(seconds=1)
        self.session.save(update_fields=["deadline"])
        gate = Barrier(2)

        def run(read):
            try:
                gate.wait(timeout=10)
                if read:
                    client = Client()
                    client.force_login(self.customer)
                    response = client.get(self.url.removesuffix("messages/"))
                    self.assertEqual(response.status_code, 200)
                else:
                    call_command("reconcile_communication_expiry")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(run, read) for read in (True, False)]
            for job in jobs:
                job.result(timeout=15)
        call_command("reconcile_communication_expiry")
        self.assertEqual(self.session.events.filter(code="session_expired").count(), 1)
        self.assertCountEqual(
            Notice.objects.filter(recipient=self.customer).values_list("code", flat=True),
            ["session_expired", "extension_response_expired"],
        )
        self.assertEqual(Notice.objects.count(), 4)

    @override_settings(MESSAGING_ACCOUNT_SEND_PER_MINUTE=1)
    def test_account_budget_across_conversations_keeps_replays(self):
        key = uuid4()
        self.assertEqual(self.send(key).status_code, 201)
        second = User.objects.create_user(username="second_lawyer", role=User.Role.LAWYER)
        qualified_lawyer(second)
        reservation = Reservation.objects.create(
            customer=self.customer, lawyer=second, mode="immediate", slot=self.reservation.slot,
        )
        Session.objects.create(reservation=reservation, scheduled_at=self.session.scheduled_at,
                               started_at=self.session.started_at, deadline=self.session.deadline)
        self.assertEqual(self.send(key).status_code, 200)
        self.url = f"/api/v1/consultations/{reservation.pk}/messages/"
        self.assertEqual(self.send().status_code, 429)
        self.assertEqual(Message.objects.count(), 1)

    def test_body_page_and_account_state_limits(self):
        with override_settings(MESSAGING_MAX_REQUEST_BYTES=32):
            self.assertEqual(self.send().status_code, 413)
        with override_settings(MESSAGING_ACCOUNT_SEND_PER_MINUTE=True):
            self.assertEqual(self.send().status_code, 503)
        self.assertEqual(self.send().status_code, 201)
        self.assertEqual(self.send().status_code, 201)
        with override_settings(MESSAGING_PAGE_SIZE=1):
            self.assertEqual(len(self.client.get(self.url).json()["messages"]), 1)
            self.assertEqual([item["sequence"] for item in self.client.get(self.url + "?after=1").json()["messages"]], [2])
        User.objects.filter(pk=self.customer.pk).update(is_active=False)
        self.assertIn(self.client.get(self.url).status_code, (401, 403, 404))
        self.assertIn(self.client.get("/api/v1/notices/").status_code, (401, 403, 404))

    @override_settings(MESSAGING_PAGE_SIZE=1)
    def test_mixed_notice_publishers_recover_in_commit_order(self):
        from threading import Event

        from django.db import transaction

        from .service import publish, publish_recipient

        first_allocated, second_entered, release = Event(), Event(), Event()

        def run_first():
            try:
                with transaction.atomic():
                    publish_recipient(self.customer.pk, "document:fixture", "document_quarantined")
                    first_allocated.set()
                    if not release.wait(10):
                        raise RuntimeError("test timed out before commit")
            finally:
                connections.close_all()

        def run_second():
            try:
                second_entered.set()
                publish(self.reservation, "payment:fixture", "simulated_payment_succeeded", self.lawyer.pk)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(run_first)
            try:
                self.assertTrue(first_allocated.wait(10))
                second = pool.submit(run_second)
                self.assertTrue(second_entered.wait(10))
                # The second producer reaches the database but cannot commit out of order.
                from concurrent.futures import TimeoutError

                with self.assertRaises(TimeoutError):
                    second.result(timeout=0.25)
                self.assertEqual(self.client.get("/api/v1/notices/").json(), [])
            finally:
                release.set()
            first.result(timeout=10)
            second.result(timeout=10)
        publish(self.reservation, "payment:fixture", "simulated_payment_succeeded", self.lawyer.pk)
        page = self.client.get("/api/v1/notices/").json()
        self.assertEqual([item["code"] for item in page], ["document_quarantined"])
        page = self.client.get(f"/api/v1/notices/?after={page[0]['id']}").json()
        self.assertEqual([item["code"] for item in page], ["simulated_payment_succeeded"])
        self.assertEqual(self.client.get(f"/api/v1/notices/?after={page[0]['id']}").json(), [])

    def test_real_postgresql_disconnect_before_commit_and_lost_response_after_commit(self):
        from .service import publish

        key = uuid4()
        self.client.raise_request_exception = False

        def disconnect(*args):
            publish(*args)
            pid = connection.connection.info.backend_pid
            with connection.copy() as control:
                with control.cursor() as cursor:
                    cursor.execute("SELECT pg_terminate_backend(%s, 5000)", [pid])
                    self.assertTrue(cursor.fetchone()[0])

        with patch("communications.service.publish", side_effect=disconnect):
            failed = self.send(key)
        self.assertIn(failed.status_code, (500, 503))
        connection.close()
        self.assertEqual(self.client.get(self.url).json()["messages"], [])
        self.assertFalse(Notice.objects.exists())

        # Drop the response after the service's atomic block has committed.
        # This models lost HTTP acknowledgement, rather than lost SQL COMMIT acknowledgement.
        with patch("communications.views.Response", side_effect=RuntimeError("synthetic transport loss")):
            self.assertEqual(self.send(key).status_code, 500)
        message = Message.objects.get()
        self.assertEqual(message.sequence, 1)
        self.assertEqual(Notice.objects.count(), 1)
        peer = Client()
        peer.force_login(self.lawyer)
        ack = self.url + f"{message.pk}/ack/"
        read = peer.post(ack, {"action":"read"}, content_type="application/json").json()
        replay = self.send(key)
        self.assertEqual(replay.status_code, 200)
        self.assertEqual(replay.json(), read)
        self.assertEqual(self.client.get(self.url).json()["messages"], [read])
        self.assertEqual(Message.objects.count(), 1)
        self.assertEqual(Notice.objects.count(), 1)

    @override_settings(SIMULATED_PAYMENTS_ENABLED=True)
    def test_extension_payment_expiry_and_settlement_race(self):
        from django.core.management import call_command

        from consultations.models import Extension
        from payments.models import ExtensionSettlement, Quote, Settlement
        from scheduling.models import WorkWindow

        self.reservation.operational_slot = self.reservation.slot
        self.reservation.save(update_fields=["operational_slot"])
        session_end = self.session.deadline
        cutoff = session_end - timedelta(minutes=2)
        WorkWindow.objects.create(lawyer=self.lawyer, mode="immediate",
                                  slot=Range(self.session.started_at, session_end + timedelta(hours=1), "[)"))
        quote = Quote.objects.create(reservation=self.reservation, amount_toman=450000,
                                     tariff_version="synthetic", expires_at=cutoff, duration_minutes=30)
        Settlement.objects.create(quote=quote, amount_toman=450000, tariff_version="synthetic", paid_at=now())
        for route in ("read", "command", "successful_payment"):
            with self.subTest(route=route):
                hold = Reservation.objects.create(
                    customer=self.customer, lawyer=self.lawyer, mode="immediate", state=Reservation.State.HELD,
                    expires_at=cutoff, slot=Range(session_end, session_end + timedelta(minutes=15), "[)"),
                )
                extension = Extension.objects.create(
                    session=self.session, request_key=uuid4(), minutes=15, state=Extension.State.APPROVED,
                    payment_deadline=cutoff, capacity_hold=hold,
                )
                payment = self.url.removesuffix("messages/") + f"extensions/{extension.pk}/simulated-payment/"
                gate = Barrier(2)

                def run(pay):
                    try:
                        connection.ensure_connection()
                        pid = connection.connection.info.backend_pid
                        client = Client()
                        client.force_login(self.customer)
                        gate.wait(timeout=10)
                        if pay:
                            return pid, client.post(payment, {"outcome":"approved"}, content_type="application/json").status_code
                        if route == "read":
                            return pid, client.get(self.url.removesuffix("messages/")).status_code
                        call_command("reconcile_communication_expiry")
                        return pid, 200
                    finally:
                        connections.close_all()

                clock = cutoff - timedelta(seconds=1) if route == "successful_payment" else cutoff
                with patch("communications.expiry.now", return_value=clock), patch(
                    "payments.service.server_now", return_value=clock,
                ), ThreadPoolExecutor(max_workers=2) as pool:
                    jobs = [pool.submit(run, pay) for pay in (True, False)]
                    (pid, status), (reader_pid, reader_status) = [job.result(timeout=15) for job in jobs]
                self.assertNotEqual(pid, reader_pid)
                self.assertEqual(reader_status, 200)
                with patch("communications.expiry.now", return_value=cutoff):
                    call_command("reconcile_communication_expiry")
                    call_command("reconcile_communication_expiry")
                expired = Notice.objects.filter(event_key__startswith=f"expiry:{extension.pk}:")
                if route == "successful_payment":
                    self.assertEqual(status, 201)
                    self.assertFalse(expired.exists())
                    self.assertTrue(ExtensionSettlement.objects.filter(extension=extension).exists())
                    self.assertEqual(Notice.objects.filter(code="extension_applied").count(), 1)
                else:
                    self.assertEqual(status, 409)
                    self.assertEqual(expired.count(), 2)
                    self.assertFalse(ExtensionSettlement.objects.filter(extension=extension).exists())
                    hold.state = Reservation.State.EXPIRED
                    hold.save(update_fields=["state"])

    def test_ingress_rejects_oversize_before_parser_and_bounds_page_bytes(self):
        import tracemalloc

        from rest_framework.parsers import JSONParser

        payload = '{"text":"' + "a" * 100000 + '"}'
        with patch.object(JSONParser, "parse", side_effect=AssertionError("unexpected parsing")):
            response = self.client.post(self.url, payload, content_type="application/json")
        self.assertEqual(response.status_code, 413)
        self.assertFalse(Message.objects.exists())
        text = "آ" * 4000
        self.assertEqual(self.send(text=text).status_code, 201)
        with override_settings(MESSAGING_PAGE_SIZE=1):
            tracemalloc.start()
            try:
                response = self.client.get(self.url)
                _, peak = tracemalloc.get_traced_memory()
            finally:
                tracemalloc.stop()
        self.assertEqual(response.json()["messages"][0]["text"], text)
        self.assertLess(len(response.content), 16384)
        self.assertLess(peak, 8 * 1024 * 1024)
