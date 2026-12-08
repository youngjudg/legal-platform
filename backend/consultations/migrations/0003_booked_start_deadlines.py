from datetime import timedelta

from django.db import migrations
from django.db.models import Q


def populate_deadlines(apps, schema_editor):
    reservation = apps.get_model("scheduling", "Reservation")
    alias = schema_editor.connection.alias
    candidates = reservation.objects.using(alias).filter(
        mode__in=("immediate", "scheduled"), operational_slot__isnull=True,
        session__started_at__isnull=True,
    ).filter(Q(state="confirmed") | Q(state="held", request_key__isnull=False))
    for item in candidates.iterator():
        if item.slot.lower is not None and item.slot.upper is not None and not item.slot.isempty:
            minutes = 10 if item.mode == "immediate" else 15
            reservation.objects.using(alias).filter(pk=item.pk).update(
                start_before=min(item.slot.upper, item.slot.lower + timedelta(minutes=minutes)),
            )


class Migration(migrations.Migration):
    dependencies = [
        ("consultations", "0002_backfill_ended_capacity"),
        ("scheduling", "0005_reservation_start_before"),
    ]
    operations = [migrations.RunPython(populate_deadlines, migrations.RunPython.noop)]
