from datetime import timedelta

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase
from django.utils.timezone import now
from psycopg.types.range import Range


class PricingMigrationTests(TransactionTestCase):
    def test_existing_receipts_survive_without_inferred_tariff_or_duration(self):
        executor = MigrationExecutor(connection)
        latest = executor.loader.graph.leaf_nodes()
        previous = [
            ("payments", "0001_initial"),
            ("consultations", "0003_booked_start_deadlines"),
        ]
        try:
            executor.migrate(previous)
            apps = executor.loader.project_state(previous).apps
            user = apps.get_model("identity", "User")
            owner = user.objects.create(username="migration-synthetic-customer")
            lawyer = user.objects.create(username="migration-synthetic-lawyer", role="lawyer")
            point = now()
            reservation = apps.get_model("scheduling", "Reservation").objects.create(
                customer=owner, lawyer=lawyer, slot=Range(point, point+timedelta(minutes=30), "[)"),
            )
            quote = apps.get_model("payments", "Quote").objects.create(
                reservation=reservation, amount_toman=9007199254740993, tariff_version="migration-synthetic",
                expires_at=point+timedelta(minutes=5),
            )
            receipt_id = apps.get_model("payments", "Settlement").objects.create(
                quote=quote, amount_toman=quote.amount_toman, tariff_version=quote.tariff_version,
                paid_at=point,
            ).pk
        finally:
            MigrationExecutor(connection).migrate(latest)
        apps = MigrationExecutor(connection).loader.project_state(latest).apps
        receipt = apps.get_model("payments", "Settlement").objects.get(pk=receipt_id)
        self.assertEqual(receipt.amount_toman, 9007199254740993)
        self.assertEqual(receipt.quote.tariff_version, "migration-synthetic")
        self.assertIsNone(receipt.quote.duration_minutes)
        self.assertEqual(receipt.quote.channel, "")
        self.assertFalse(apps.get_model("payments", "Tariff").objects.exists())
