"""Create a realistic demo account so charts, insights and budgets have something to show.

    python manage.py seed_demo                  # demo@spendwise.app / DemoPass123!
    python manage.py seed_demo --reset          # wipe that account's data and regenerate

Development and demonstrations only: refuses to run when DEBUG is off unless --force is given.
Data is deterministic (fixed random seed) so screenshots and tests are reproducible.
"""
import calendar
import random
from datetime import date, timedelta
from decimal import Decimal

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import User
from apps.budgets import services as budget_services
from apps.budgets.models import Budget
from apps.notifications.models import Notification
from apps.recurring.models import RecurringTransaction
from apps.savings_goals import services as goal_services
from apps.savings_goals.models import SavingsContribution, SavingsGoal
from apps.transactions.models import Category, Transaction
from common.timeutils import add_months, user_today

# (category, type, how many per month (min, max), amount range, payment methods)
RECURRING_RANDOM = [
    ("Food", "expense", (14, 22), (6, 70), ["debit_card", "credit_card", "cash", "upi"]),
    ("Transportation", "expense", (6, 12), (3, 45), ["debit_card", "cash", "upi"]),
    ("Shopping", "expense", (2, 5), (25, 180), ["credit_card", "debit_card"]),
    ("Entertainment", "expense", (3, 6), (9, 60), ["credit_card", "upi"]),
    ("Healthcare", "expense", (0, 2), (20, 120), ["debit_card", "cash"]),
    ("Others", "expense", (1, 3), (5, 40), ["cash", "upi"]),
]
FIXED = [  # (category, type, day of month, amount, method, description)
    ("Salary", "income", 1, "4200.00", "bank_transfer", "Monthly salary"),
    ("Rent", "expense", 3, "1350.00", "bank_transfer", "Apartment rent"),
    ("Bills", "expense", 5, "55.00", "bank_transfer", "Internet"),
    ("Bills", "expense", 7, "35.00", "bank_transfer", "Mobile plan"),
]
DESCRIPTIONS = {
    "Food": ["Groceries", "Lunch", "Dinner out", "Coffee", "Takeaway", "Farmers market"],
    "Transportation": ["Fuel", "Metro pass", "Taxi", "Parking", "Bus ticket"],
    "Shopping": ["Clothes", "Home goods", "Electronics accessory", "Books", "Gift for friend"],
    "Entertainment": ["Movie night", "Streaming subscription", "Concert", "Gaming", "Bowling"],
    "Healthcare": ["Pharmacy", "Doctor visit", "Dental check-up"],
    "Others": ["Haircut", "Laundry", "Misc"],
}
# Standing rules for the Recurring page. They start *after* today, so they never duplicate the seeded history.
RECURRING = [  # (category, type, day of month, amount, payment method, description)
    ("Salary", "income", 1, "4200.00", "bank_transfer", "Monthly salary"),
    ("Rent", "expense", 3, "1350.00", "bank_transfer", "Apartment rent"),
    ("Bills", "expense", 7, "35.00", "bank_transfer", "Mobile plan"),
    ("Entertainment", "expense", 12, "15.99", "credit_card", "Streaming subscription"),
]
# (name, target, days until target date or None, contributions as (days ago, amount))
GOALS = [
    ("Emergency fund", "6000.00", 365, [(210, "500.00"), (180, "400.00"), (150, "400.00"), (120, "450.00"), (90, "400.00"), (60, "400.00"), (30, "450.00"), (5, "400.00")]),
    ("Summer vacation", "2400.00", 120, [(75, "300.00"), (40, "350.00"), (12, "250.00")]),
    ("New laptop", "1200.00", None, [(80, "400.00"), (45, "400.00"), (10, "400.00")]),  # completed
]
BUDGETS = {None: "3200.00", "Food": "550.00", "Shopping": "250.00", "Entertainment": "150.00", "Transportation": "200.00"}


class Command(BaseCommand):
    help = "Create a demo user with realistic transactions and budgets (development only)."

    def add_arguments(self, parser):
        parser.add_argument("--email", default="demo@spendwise.app")
        parser.add_argument("--password", default="DemoPass123!")
        parser.add_argument("--months", type=int, default=12)
        parser.add_argument("--reset", action="store_true", help="Delete the account's existing data first")
        parser.add_argument("--force", action="store_true", help="Allow running with DEBUG=False")

    @transaction.atomic
    def handle(self, *args, email, password, months, reset, force, **options):
        if not settings.DEBUG and not force:
            raise CommandError("Refusing to seed demo data while DEBUG is off. Use --force if you really mean it.")
        if not 1 <= months <= 36:
            raise CommandError("--months must be between 1 and 36.")

        user, created = User.objects.get_or_create(email=email.lower())
        if created:
            user.set_password(password)
            user.save()
        elif not reset:
            raise CommandError(f"{email} already exists. Re-run with --reset to wipe and regenerate its data.")
        else:
            Transaction.objects.filter(user=user).delete()
            Budget.objects.filter(user=user).delete()
            RecurringTransaction.objects.filter(user=user).delete()
            SavingsGoal.objects.filter(user=user).delete()
            Notification.objects.filter(user=user).delete()
            user.set_password(password)
            user.save()

        rng = random.Random(42)
        cats = {(c.name, c.type): c for c in Category.objects.filter(user__isnull=True)}
        today = user_today(user)
        rows = []
        for back in range(months - 1, -1, -1):
            month = add_months(today, -back)
            last_day = today.day if back == 0 else calendar.monthrange(month.year, month.month)[1]
            rows += self._month(rng, cats, user, month, last_day, is_current=(back == 0))
        Transaction.objects.bulk_create(rows, batch_size=500)

        for name, ctype, day, amount, method, description in RECURRING:
            first = today.replace(day=day) if today.day < day else add_months(today, 1).replace(day=day)
            RecurringTransaction.objects.create(user=user, category=cats[(name, ctype)], type=ctype, amount=Decimal(amount),
                                                payment_method=method, description=description, frequency="monthly",
                                                start_date=first)

        for name, target, days_ahead, contributions in GOALS:
            goal = SavingsGoal.objects.create(user=user, name=name, target_amount=Decimal(target),
                                              target_date=today + timedelta(days=days_ahead) if days_ahead else None)
            SavingsContribution.objects.bulk_create([
                SavingsContribution(goal=goal, amount=Decimal(amount), date=today - timedelta(days=ago), note="Monthly saving")
                for ago, amount in contributions])
            goal_services.check_completion(goal)

        current = add_months(today, 0)
        for back in range(3):
            month = add_months(current, -back)
            for name, amount in BUDGETS.items():
                category = cats[(name, "expense")] if name else None
                budget, _ = Budget.objects.update_or_create(user=user, category=category, month=month,
                                                            defaults={"amount": Decimal(amount)})
                if back == 0:
                    budget_services.safe(budget_services.evaluate_budget, budget)  # fills the notifications page

        self.stdout.write(self.style.SUCCESS(
            f"Seeded {len(rows)} transactions over {months} months for {user.email}"
            + (f" (password: {password})" if created or reset else "")))

    def _month(self, rng, cats, user, month, last_day, is_current):
        out = []

        def add(cat_name, ctype, day, amount, method, description):
            if day > last_day:
                return
            cat = cats[(cat_name, ctype)]
            out.append(Transaction(user=user, category=cat, type=ctype, amount=Decimal(str(amount)),
                                   date=date(month.year, month.month, day), payment_method=method,
                                   description=description))

        for cat_name, ctype, day, amount, method, description in FIXED:
            add(cat_name, ctype, day, amount, method, description)
        add("Bills", "expense", 10, f"{rng.uniform(55, 95):.2f}", "bank_transfer", "Electricity")
        if rng.random() < 0.6:
            add("Freelancing", "income", rng.randint(10, 25), f"{rng.uniform(300, 900):.2f}", "bank_transfer", "Freelance project")
        if month.month in (3, 6, 9, 12):
            add("Investments", "income", 15, f"{rng.uniform(40, 120):.2f}", "bank_transfer", "Dividends")
        if rng.random() < 0.15:
            add("Gifts", "income", rng.randint(2, 28), f"{rng.uniform(20, 100):.2f}", "cash", "Birthday gift")
        if rng.random() < 0.3:
            add("Education", "expense", rng.randint(2, 28), f"{rng.uniform(30, 150):.2f}", "credit_card", "Online course")
        if rng.random() < 0.25:
            add("Travel", "expense", rng.randint(2, 28), f"{rng.uniform(150, 600):.2f}", "credit_card", "Weekend trip")

        for cat_name, ctype, (lo, hi), (amin, amax), methods in RECURRING_RANDOM:
            count = rng.randint(lo, hi)
            if is_current:  # only part of the month has happened
                count = max(1, round(count * last_day / 30)) if hi else 0
            boost = 1.25 if (is_current and cat_name == "Food") else 1.0  # gives the insights something to say
            for _ in range(count):
                add(cat_name, ctype, rng.randint(1, max(last_day, 1)), f"{rng.uniform(amin, amax) * boost:.2f}",
                    rng.choice(methods), rng.choice(DESCRIPTIONS[cat_name]))
        return out
