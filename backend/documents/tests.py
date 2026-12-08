from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier
from unittest.mock import patch
from zipfile import ZipFile

from django.db import connection, connections
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TransactionTestCase, override_settings
from django.conf import settings
from PIL import Image
from pypdf import PdfWriter

from identity.models import User

from .upload import LimitUpload
from django.core.files.uploadhandler import StopUpload
from .models import Audit, Content, Document, Version
from .service import update_synthetic_grant


@override_settings(DOCUMENT_SYNTHETIC_UPLOADS=True, DOCUMENT_SYNTHETIC_DOWNLOADS=True)
class DocumentTests(TransactionTestCase):
    def setUp(self):
        self.owner = User.objects.create_user(username="synthetic_owner")
        self.client.force_login(self.owner)

    def upload(self, *files, url="/api/v1/documents/"):
        payload = {"files": files}
        if url == "/api/v1/documents/":
            payload["classification"] = "case"
        return self.client.post(url, payload)

    def image(self, kind="PNG", name="synthetic.png"):
        image = BytesIO()
        Image.new("RGB", (4, 4), "white").save(image, kind)
        return SimpleUploadedFile(name, image.getvalue(), content_type="application/octet-stream")

    def pdf(self, *, active=False, encrypted=False):
        writer = PdfWriter()
        writer.add_blank_page(width=100, height=100)
        if active:
            from pypdf.generic import NameObject

            writer.root_object[NameObject("/OpenAction")] = NameObject("/Fit")
        if encrypted:
            writer.encrypt("synthetic")
        data = BytesIO()
        writer.write(data)
        return SimpleUploadedFile("synthetic.pdf", data.getvalue())

    def docx(self, *, extra=None):
        data = BytesIO()
        with ZipFile(data, "w") as archive:
            archive.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
            archive.writestr("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
            archive.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>')
            if extra:
                archive.writestr(extra, b"synthetic")
        return SimpleUploadedFile("synthetic.docx", data.getvalue())

    def test_allowed_and_forbidden_formats(self):
        self.assertEqual(self.upload(self.image(), self.image("JPEG", "example.jpeg"), self.pdf(), self.docx()).status_code, 201)
        for file in (self.image(name="wrong.pdf"), self.pdf(active=True), self.pdf(encrypted=True),
                     self.docx(extra="word/vbaProject.bin"), SimpleUploadedFile("short.png", b"bad"),
                     *(SimpleUploadedFile(f"x.{ext}", b"synthetic") for ext in
                       ("svg", "html", "exe", "zip", "rar", "mp3", "m4a", "wav", "mp4"))):
            with self.subTest(name=file.name):
                self.assertEqual(self.upload(file).status_code, 400)
        self.assertEqual(Document.objects.count(), 4)

    def test_exact_byte_count_and_batch_bounds(self):
        for kind, factory in (
            ("png", self.image), ("jpg", lambda: self.image("JPEG", "example.jpg")),
            ("pdf", self.pdf), ("docx", self.docx),
        ):
            with self.subTest(kind=kind):
                size = factory().size
                with override_settings(DOCUMENT_UPLOAD_LIMITS={**settings.DOCUMENT_UPLOAD_LIMITS, kind: size}):
                    self.assertEqual(self.upload(factory()).status_code, 201)
                with override_settings(DOCUMENT_UPLOAD_LIMITS={**settings.DOCUMENT_UPLOAD_LIMITS, kind: size - 1}):
                    self.assertEqual(self.upload(factory()).status_code, 413)
        self.assertEqual(self.upload(*(self.image() for _ in range(10))).status_code, 201)
        self.assertEqual(self.upload(*(self.image() for _ in range(11))).status_code, 413)
        size = self.image().size
        config = {**{key:size for key in ("jpg", "png", "pdf", "docx")}, "count":10, "total":2*size - 1}
        with override_settings(DOCUMENT_UPLOAD_LIMITS=config):
            self.assertEqual(self.upload(self.image(), self.image()).status_code, 413)
        with override_settings(DOCUMENT_UPLOAD_LIMITS={}):
            self.assertEqual(self.upload(self.image()).status_code, 503)

    def test_quarantine_grant_revocation_and_version_scope(self):
        file = self.image(name="private-marker.png")
        payload = file.read()
        file.seek(0)
        first = self.upload(file).json()[0]
        identifier = first["id"]
        root = f"/api/v1/documents/{identifier}/versions/"
        self.assertEqual(self.client.get(root + "1/").status_code, 404)
        self.assertEqual(self.upload(self.image(), url=root).json()[0]["version"], 2)
        Version.objects.update(security=Version.Security.SYNTHETIC_CLEAR)
        lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        for user in (lawyer, User.objects.create_user(username="other"),
                     User.objects.create_user(username="admin", role=User.Role.MANAGEMENT)):
            client = Client()
            client.force_login(user)
            self.assertIn(client.get(root + "1/").status_code, (403, 404))
            self.assertIn(client.post(root, {"files":self.image()}).status_code, (403, 404))
        self.assertIn(Client().get(root + "1/").status_code, (401, 403))
        self.assertEqual(self.client.get("/media/private-marker.png").status_code, 404)
        owner_download = self.client.get(root + "1/")
        self.assertEqual(owner_download.content, payload)
        self.assertIn("attachment", owner_download["Content-Disposition"])
        self.assertNotIn("private-marker", str(dict(owner_download.headers)))
        self.assertEqual(owner_download["Cache-Control"], "private, no-store")
        client = Client()
        client.force_login(lawyer)
        update_synthetic_grant(self.owner, identifier, 2, lawyer)
        self.assertEqual(client.get(root + "2/").status_code, 200)
        self.assertEqual(client.get(root + "1/").status_code, 404)
        update_synthetic_grant(self.owner, identifier, 2, lawyer, revoke=True)
        self.assertEqual(client.get(root + "2/").status_code, 404)
        self.assertEqual(Audit.objects.filter(code="grant_revoked").count(), 1)
        Content.objects.filter(version__number=1).update(data=b"corrupted")
        self.assertEqual(self.client.get(root + "1/").status_code, 503)

    def test_storage_and_database_failure_are_atomic(self):
        self.client.raise_request_exception = False
        for target in ("documents.service.storage.put", "documents.service.Audit.objects.create"):
            with patch(target, side_effect=RuntimeError("private-marker")):
                response = self.upload(self.image())
            self.assertEqual(response.status_code, 500)
            self.assertNotIn(b"private-marker", response.content)
            self.assertFalse(Document.objects.exists())
            self.assertFalse(Content.objects.exists())
        self.assertEqual(self.upload(self.image()).status_code, 201)
        self.assertEqual(Content.objects.count(), 1)

    def test_concurrent_version_uploads_use_distinct_postgresql_connections(self):
        identifier = self.upload(self.image()).json()[0]["id"]
        root = f"/api/v1/documents/{identifier}/versions/"
        gate = Barrier(2)

        def append():
            try:
                client = Client()
                client.force_login(self.owner)
                connection.ensure_connection()
                pid = connection.connection.info.backend_pid
                gate.wait(timeout=10)
                result = client.post(root, {"files": self.image()})
                return pid, result.status_code, result.json()
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            jobs = [pool.submit(append) for _ in range(2)]
            results = [job.result(timeout=20) for job in jobs]
        self.assertEqual(len({pid for pid, _, _ in results}), 2)
        self.assertEqual({status for _, status, _ in results}, {201})
        self.assertEqual({payload[0]["version"] for _, _, payload in results}, {2, 3})

    @override_settings(DOCUMENT_SYNTHETIC_UPLOADS=False, DOCUMENT_SYNTHETIC_DOWNLOADS=False)
    def test_default_switches_block_synthetic_operation(self):
        self.assertEqual(self.upload(self.image()).status_code, 404)
        self.assertFalse(Document.objects.exists())

    def test_streaming_handler_rejects_file_before_staging_oversize_bytes(self):
        from django.test import RequestFactory

        request = RequestFactory().post("/api/v1/documents/")
        policy = dict(settings.DOCUMENT_UPLOAD_LIMITS, png=4)
        handler = LimitUpload(request, policy)
        handler.new_file("files", "fixture.png", "image/png", None)
        self.assertEqual(handler.receive_data_chunk(b"1234", 0), b"1234")
        with self.assertRaises(StopUpload):
            handler.receive_data_chunk(b"5", 4)
        self.assertTrue(request.document_upload_rejected)
