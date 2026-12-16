"""Generate every recurring transaction that is due. Run daily from cron; safe to run as often as you like.

    python manage.py generate_recurring
    python manage.py generate_recurring --as-of 2026-04-20   # force one cut-off date for everyone
"""
from datetime import date

from django.core.management.base import BaseCommand, CommandError

from apps.recurring.services import generate_due_transactions


class Command(BaseCommand):
    help = "Create transactions for all recurring rules that are due."

    def add_arguments(self, parser):
        parser.add_argument("--as-of", help="YYYY-MM-DD cut-off (default: each user's own today)")

    def handle(self, *args, as_of=None, **options):
        cutoff = None
        if as_of:
            try:
                cutoff = date.fromisoformat(as_of)
            except ValueError:
                raise CommandError("--as-of must look like 2026-04-20")
        result = generate_due_transactions(as_of=cutoff)
        self.stdout.write(self.style.SUCCESS(
            f"Processed {result.rules_processed} rule(s), created {result.transactions_created} transaction(s)."))
        if result.errors:  # non-zero exit so cron/monitoring notices
            raise CommandError(f"{result.errors} rule(s) failed (see logs). The others were processed normally.")
