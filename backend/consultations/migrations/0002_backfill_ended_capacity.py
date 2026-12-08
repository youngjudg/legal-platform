from django.db import migrations, models
from psycopg.types.range import Range


def backfill_ended_capacity(apps, schema_editor):
    Session = apps.get_model("consultations", "Session")
    Reservation = apps.get_model("scheduling", "Reservation")
    alias = schema_editor.connection.alias
    sessions = Session.objects.using(alias).filter(
        started_at__isnull=False, ended_at__lt=models.F("deadline"),
        reservation__operational_slot__isnull=True,
    )
    for session in sessions.iterator():
        Reservation.objects.using(alias).filter(pk=session.reservation_id).update(
            operational_slot=Range(session.started_at, max(session.started_at, session.ended_at), "[)"),
        )




class Migration(migrations.Migration):
    dependencies = [
        ("consultations", "0001_initial"),
        ("scheduling", "0004_remove_reservation_no_overlapping_lawyer_capacity_and_more"),
    ]
    operations = [migrations.RunPython(backfill_ended_capacity)]
