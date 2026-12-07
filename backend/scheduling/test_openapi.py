import json
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

import psycopg
from django.db import OperationalError
from django.test import Client, TestCase
from django.utils import timezone
from jsonschema import Draft202012Validator

from identity.models import User
from qualification.fixtures import qualified_lawyer

from .models import Reservation


class OpenApiBehaviorTests(TestCase):
    def assert_contract(self, path, method, response, status, code=None):
        self.assertEqual(response.status_code, status)
        spec = json.loads((Path(__file__).resolve().parents[1] / "openapi.yaml").read_text())
        response_spec = spec["paths"][path][method]["responses"][str(status)]
        name = response_spec["content"]["application/json"]["schema"]["$ref"].split("/")[-1]
        Draft202012Validator(spec["components"]["schemas"][name],
                             format_checker=Draft202012Validator.FORMAT_CHECKER).validate(response.json())
        if code:
            self.assertEqual(response.json()["code"], code)

    def test_api_contract_matrix(self):
        session = "/api/v1/session/"
        reservations = "/api/v1/reservations/"
        detail = reservations + "{id}/"
        user = User.objects.create_user(username="synthetic_owner", password="synthetic-only-b12")
        lawyer = User.objects.create_user(username="synthetic_lawyer", role=User.Role.LAWYER)
        qualified_lawyer(lawyer)
        other = User.objects.create_user(username="synthetic_other")
        client = Client(enforce_csrf_checks=True)
        status = client.get(session)
        self.assert_contract(session, "get", status, 200)
        token = status.json()["csrfToken"]
        login = {"username":user.username, "password":"synthetic-only-b12"}
        self.assert_contract(session, "post", client.post(session, login, content_type="application/json"),
                             403, "csrf_rejected")
        self.assert_contract(reservations, "post", client.post(reservations), 401, "authentication_required")
        rejected = client.post(session, {**login, "password":"synthetic-wrong"},
                               content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assert_contract(session, "post", rejected, 401, "invalid_credentials")
        response = client.post(session, login, content_type="application/json", HTTP_X_CSRFTOKEN=token)
        self.assert_contract(session, "post", response, 200)
        headers = {"HTTP_X_CSRFTOKEN": response.json()["csrfToken"]}
        start = timezone.now() + timedelta(days=1)
        payload = {"lawyer":str(lawyer.pk), "start":start.isoformat(),
                   "end":(start+timedelta(hours=1)).isoformat()}

        def submit(data):
            return client.post(reservations, data, content_type="application/json", **headers)

        self.assert_contract(reservations, "post", submit({}), 400, "invalid_input")
        created = submit(payload)
        self.assert_contract(reservations, "post", created, 201)
        self.assert_contract(reservations, "post", submit(payload), 409, "capacity_conflict")
        path = reservations + created.json()["id"] + "/"
        self.assert_contract(detail, "get", client.get(path), 200)
        updated = client.patch(path, {"note":"synthetic"}, content_type="application/json", **headers)
        self.assert_contract(detail, "patch", updated, 200)
        separate = Client()
        separate.force_login(other)
        self.assert_contract(detail, "get", separate.get(path), 404, "not_found")

        def unavailable(*args, **kwargs):
            raise OperationalError("synthetic") from psycopg.errors.ConnectionFailure("synthetic")

        with patch.object(Reservation.objects, "filter", side_effect=unavailable):
            self.assert_contract(detail, "get", client.get(path), 503, "temporarily_unavailable")
        client.raise_request_exception = False
        with patch.object(Reservation.objects, "filter", side_effect=RuntimeError("synthetic")):
            self.assert_contract(detail, "get", client.get(path), 500, "internal_error")
        self.assert_contract(session, "delete", client.delete(session, **headers), 200)
