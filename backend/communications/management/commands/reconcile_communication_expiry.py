from django.core.management.base import BaseCommand

from communications.expiry import reconcile_due


class Command(BaseCommand):
    help = "Reconcile due synthetic consultation and extension notices."

    def handle(self, *args, **options):
        reconcile_due()
