"""Real parallel workers against real Postgres: proves the row lock + unique constraint, not just the logic.

Threads need to see committed rows, so this test cannot run inside pytest-django's usual per-test
transaction. It commits its own data and deletes exactly that data afterwards (no table flush, so the
default categories and every other test are unaffected).
"""
import threading
from datetime import date

import pytest
from django.db import connections

from apps.accounts.models import User
from apps.recurring import services
from apps.recurring.models import RecurringTransaction
from apps.transactions.models import Category, Transaction

EMAIL = "race-test@example.com"


@pytest.fixture
def committed_db(django_db_setup, django_db_blocker):
    with django_db_blocker.unblock():
        User.objects.filter(email=EMAIL).delete()     # in case a previous run was killed half-way
        try:
            yield
        finally:
            User.objects.filter(email=EMAIL).delete()  # cascades to rules, transactions, notifications, profile


def test_parallel_workers_never_duplicate_or_double_process(committed_db):
    user = User.objects.create_user(EMAIL, "S3cure-pass-123!")
    rent = Category.objects.get(user__isnull=True, name="Rent", type="expense")
    rules = [RecurringTransaction.objects.create(user=user, category=rent, type="expense", amount="10.00",
                                                 description=f"rule {i}", frequency="monthly",
                                                 start_date=date(2026, 1, 15)) for i in range(6)]
    as_of = date(2026, 6, 20)                                   # 6 occurrences per rule = 36 in total
    workers, barrier, results, failures = 4, threading.Barrier(4), [], []

    def worker():
        try:
            barrier.wait()                                      # start every worker at the same instant
            results.append(services.generate_due_transactions(as_of=as_of))
        except Exception as exc:  # noqa: BLE001
            failures.append(exc)
        finally:
            connections.close_all()

    threads = [threading.Thread(target=worker) for _ in range(workers)]
    [t.start() for t in threads]
    [t.join(timeout=60) for t in threads]

    assert not failures
    assert sum(r.errors for r in results) == 0
    assert Transaction.objects.filter(recurring_source__in=rules).count() == 36          # exactly once each
    assert sum(r.transactions_created for r in results) == 36                            # no worker double-counted
    assert {Transaction.objects.filter(recurring_source=r).count() for r in rules} == {6}
    assert not RecurringTransaction.objects.filter(pk__in=[r.pk for r in rules]).exclude(next_due_date=date(2026, 7, 15)).exists()
