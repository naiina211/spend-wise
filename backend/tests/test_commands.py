from datetime import date
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.accounts.models import User
from apps.budgets.models import Budget
from apps.notifications.models import Notification
from apps.transactions.models import Category, Transaction
from common.timeutils import user_today

pytestmark = pytest.mark.django_db


def run(*args):
    out = StringIO()
    call_command(*args, stdout=out)
    return out.getvalue()


# ---------------- seed_demo ----------------
def test_seed_refuses_when_debug_is_off():
    with pytest.raises(CommandError, match="DEBUG"):
        run("seed_demo")                      # pytest runs with DEBUG=False, like production
    assert not User.objects.filter(email="demo@spendwise.app").exists()


def test_seed_creates_realistic_data():
    run("seed_demo", "--force")
    user = User.objects.get(email="demo@spendwise.app")
    assert user.check_password("DemoPass123!")
    txs = Transaction.objects.filter(user=user)
    assert txs.count() > 300
    today = user_today(user)
    assert txs.filter(date__gt=today).count() == 0                        # nothing in the future
    assert txs.filter(amount__lte=0).count() == 0
    assert {"income", "expense"} == set(txs.values_list("type", flat=True))
    months = {d.strftime("%Y-%m") for d in txs.values_list("date", flat=True)}
    assert len(months) == 12
    assert all(t.category.type == t.type for t in txs.select_related("category"))
    assert Budget.objects.filter(user=user, category__isnull=True).count() == 3
    assert Notification.objects.filter(user=user).exists()


def test_seed_creates_recurring_rules_that_do_not_duplicate_history():
    from apps.recurring.models import RecurringTransaction
    from apps.recurring.services import generate_due_transactions
    run("seed_demo", "--force")
    user = User.objects.get(email="demo@spendwise.app")
    rules = RecurringTransaction.objects.filter(user=user)
    today = user_today(user)
    assert rules.count() == 4 and all(r.is_active and r.next_due_date > today for r in rules)
    before = Transaction.objects.filter(user=user).count()
    assert generate_due_transactions(as_of=today).transactions_created == 0        # nothing is due, nothing doubled
    assert Transaction.objects.filter(user=user).count() == before


def test_seed_reset_replaces_recurring_rules():
    from apps.recurring.models import RecurringTransaction
    run("seed_demo", "--force")
    run("seed_demo", "--force", "--reset")
    assert RecurringTransaction.objects.count() == 4


def test_seed_creates_savings_goals_including_a_completed_one():
    from apps.savings_goals.models import SavingsContribution, SavingsGoal
    run("seed_demo", "--force")
    user = User.objects.get(email="demo@spendwise.app")
    assert SavingsGoal.objects.filter(user=user).count() == 3
    today = user_today(user)
    assert not SavingsContribution.objects.filter(goal__user=user, date__gt=today).exists()
    assert Notification.objects.filter(user=user, type="goal_completed").count() == 1     # the laptop
    run("seed_demo", "--force", "--reset")
    assert SavingsGoal.objects.filter(user=user).count() == 3


def test_seed_is_deterministic_and_reset_does_not_duplicate():
    run("seed_demo", "--force", "--months", "6")
    first = sorted(Transaction.objects.values_list("date", "amount", "description"))
    run("seed_demo", "--force", "--months", "6", "--reset")
    assert sorted(Transaction.objects.values_list("date", "amount", "description")) == first
    assert User.objects.filter(email="demo@spendwise.app").count() == 1


def test_seed_does_not_touch_an_existing_account_without_reset(user):
    Transaction.objects.create(user=user, category=Category.objects.get(user__isnull=True, name="Food", type="expense"),
                               type="expense", amount="5.00", date="2026-01-01", description="keep me")
    with pytest.raises(CommandError, match="--reset"):
        run("seed_demo", "--force", "--email", user.email)
    assert Transaction.objects.filter(user=user, description="keep me").exists()


def test_seed_never_touches_other_users(user):
    Transaction.objects.create(user=user, category=Category.objects.get(user__isnull=True, name="Food", type="expense"),
                               type="expense", amount="5.00", date="2026-01-01", description="mine")
    run("seed_demo", "--force", "--reset")
    assert Transaction.objects.filter(user=user).count() == 1


def test_seeded_account_works_with_every_analytics_endpoint(make_client):
    run("seed_demo", "--force")
    client = make_client(User.objects.get(email="demo@spendwise.app"))
    for path in ("/dashboard/summary/", "/insights/", "/analytics/income-vs-expense/", "/analytics/category-breakdown/",
                 "/analytics/weekly-trend/", "/analytics/monthly-comparison/", "/analytics/savings-trend/",
                 "/analytics/report/export/", "/budgets/summary/"):
        assert client.get("/api/v1" + path).status_code == 200, path
    dash = client.get("/api/v1/dashboard/summary/").json()
    assert dash["top_categories"] and dash["recent_transactions"]


@pytest.mark.parametrize("months", ["0", "99"])
def test_seed_validates_months(months):
    with pytest.raises(CommandError):
        run("seed_demo", "--force", "--months", months)


# ---------------- send_monthly_summaries ----------------
def add(user, name, ctype, amount, day):
    Transaction.objects.create(user=user, category=Category.objects.get(user__isnull=True, name=name, type=ctype), type=ctype,
                               amount=amount, date=day, description="x")


def test_monthly_summary_created_for_users_with_activity(user, other_user):
    add(user, "Salary", "income", "5000.00", date(2026, 3, 1))
    add(user, "Rent", "expense", "1500.00", date(2026, 3, 3))
    out = run("send_monthly_summaries", "--month", "2026-03")
    assert "Created 1" in out                                             # other_user had no activity
    n = Notification.objects.get(user=user)
    assert n.type == "monthly_summary" and n.title == "Your March 2026 summary is ready"
    assert n.message == "March 2026: income USD 5,000.00, expenses USD 1,500.00, saved 70% of income."
    assert not Notification.objects.filter(user=other_user).exists()


def test_monthly_summary_is_idempotent(user):
    add(user, "Rent", "expense", "100.00", date(2026, 3, 3))
    run("send_monthly_summaries", "--month", "2026-03")
    assert "Created 0" in run("send_monthly_summaries", "--month", "2026-03")
    assert Notification.objects.filter(user=user).count() == 1


def test_monthly_summary_for_different_months_are_separate(user):
    add(user, "Rent", "expense", "100.00", date(2026, 2, 3))
    add(user, "Rent", "expense", "100.00", date(2026, 3, 3))
    run("send_monthly_summaries", "--month", "2026-02")
    run("send_monthly_summaries", "--month", "2026-03")
    assert Notification.objects.filter(user=user).count() == 2


def test_monthly_summary_defaults_to_previous_month(user):
    from common.timeutils import add_months
    prev = add_months(user_today(user), -1)
    add(user, "Rent", "expense", "100.00", prev.replace(day=2))
    run("send_monthly_summaries")
    assert Notification.objects.get(user=user).metadata["month"] == prev.strftime("%Y-%m")


@pytest.mark.parametrize("bad", ["2026-13", "March", "2026"])
def test_monthly_summary_validates_month(bad):
    with pytest.raises(CommandError):
        run("send_monthly_summaries", "--month", bad)
