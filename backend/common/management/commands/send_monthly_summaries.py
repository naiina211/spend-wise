"""Create a 'monthly summary available' notification for every user who had activity.

Run from cron on the 1st of each month (see docs). Idempotent: running it again creates nothing new.

    python manage.py send_monthly_summaries               # previous month, per user's own timezone
    python manage.py send_monthly_summaries --month 2026-03
"""
import re
from datetime import date

from django.core.management.base import BaseCommand, CommandError

from apps.accounts.models import User
from apps.analytics import services
from apps.notifications.models import NotificationType
from apps.notifications.services import notify
from common.timeutils import add_months, user_today


class Command(BaseCommand):
    help = "Send monthly financial summary notifications."

    def add_arguments(self, parser):
        parser.add_argument("--month", help="YYYY-MM (default: the previous month)")

    def handle(self, *args, month=None, **options):
        fixed = None
        if month:
            m = re.fullmatch(r"(\d{4})-(\d{2})", month)
            if not m or not 1 <= int(m[2]) <= 12:
                raise CommandError("--month must look like 2026-03")
            fixed = date(int(m[1]), int(m[2]), 1)

        created = 0
        for user in User.objects.filter(is_active=True).select_related("profile").iterator():
            target = fixed or add_months(user_today(user), -1)
            end = services.month_end(target)
            income, expenses = services.totals(user, target, end)
            if not income and not expenses:
                continue
            rate = services.savings_percent(income, expenses)
            currency = user.profile.currency
            tail = f", saved {rate:g}% of income" if rate is not None and rate >= 0 else ""
            sent = notify(
                user, NotificationType.MONTHLY_SUMMARY, f"Your {target:%B %Y} summary is ready",
                f"{target:%B %Y}: income {currency} {income:,.2f}, expenses {currency} {expenses:,.2f}{tail}.",
                dedupe_key=f"monthly_summary:{target:%Y-%m}",
                metadata={"month": f"{target:%Y-%m}", "income": f"{income:.2f}", "expenses": f"{expenses:.2f}"})
            created += sent
        self.stdout.write(self.style.SUCCESS(f"Created {created} monthly summary notification(s)."))
