"""GET /api/v1/analytics/prediction/: isolation, dates, money format and the reasons for having no forecast.
The forecasting maths itself is tested without a database in test_ml.py."""
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest

from apps.transactions.models import Category, Transaction
from common.timeutils import add_months

pytestmark = pytest.mark.django_db
URL = "/api/v1/analytics/prediction/"
TODAY = date(2027, 1, 15)               # the last complete month is December 2026
MONEY = r"^\d+\.\d{2}$"


@pytest.fixture(autouse=True)
def _fixed_today(monkeypatch):
    monkeypatch.setattr("apps.analytics.prediction.user_today", lambda user: TODAY)


def spend(user, day, amount, category="Food", ctype="expense"):
    cat = Category.objects.get(user__isnull=True, name=category, type=ctype)
    return Transaction(user=user, category=cat, type=ctype, amount=Decimal(str(amount)), date=day, description="x")


def history(user, amounts, last=date(2026, 12, 1)):
    """One expense per month, the final one in `last`'s month. bulk_create: no signals, so it is quick."""
    n = len(amounts)
    Transaction.objects.bulk_create(
        [spend(user, add_months(last, i - n + 1).replace(day=10), a) for i, a in enumerate(amounts) if a])


def get(client):
    res = client.get(URL)
    assert res.status_code == 200
    return res.json()


SIX = ["1000.10", "1100.20", "1050.30", "1200.40", "1150.50", "1300.60"]


def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401


# ---------------- not enough history ----------------
def test_a_new_user_gets_a_reason_not_a_number(client):
    assert get(client) == {
        "status": "insufficient_data", "reason": "not_enough_history", "months_available": 0, "months_required": 6,
        "message": "Forecasts need at least 6 months of recorded expenses, and you have 0. "
                   "Keep recording your spending and a forecast will appear after 6 more months."}


def test_five_months_is_one_short(client, user):
    history(user, SIX[:5])
    d = get(client)
    assert (d["status"], d["months_available"]) == ("insufficient_data", 5)
    assert d["message"].endswith("after 1 more month.")
    assert "predicted_expenses" not in d and "history" not in d


def test_another_users_history_never_counts(client, user, other_user):
    history(other_user, [9000 + i for i in range(12)])
    assert get(client)["months_available"] == 0


def test_another_users_history_never_changes_my_forecast(client, user, other_user):
    history(user, SIX)
    before = get(client)
    history(other_user, [9000 + i for i in range(12)])
    assert before["status"] == "ok" and get(client) == before


def test_stale_history_is_refused_as_inactive(client, user):
    history(user, SIX, last=date(2026, 9, 1))           # nothing in October, November or December
    d = get(client)
    assert (d["status"], d["reason"], d["months_available"]) == ("insufficient_data", "inactive", 6)
    assert "last 3 complete months" in d["message"] and "predicted_expenses" not in d


def test_two_empty_months_are_not_yet_stale(client, user):
    history(user, SIX, last=date(2026, 10, 1))
    d = get(client)
    assert d["status"] == "ok" and [h["actual"] for h in d["history"][-2:]] == ["0.00", "0.00"]


# ---------------- the forecast ----------------
def test_the_shape_of_a_forecast(client, user):
    history(user, SIX)
    d = get(client)
    assert set(d) == {"status", "target_month", "predicted_expenses", "typical_error", "range", "model", "metrics", "candidates",
                      "history", "months_used", "months_with_data", "gap_months", "trained_from", "trained_to"}
    assert set(d["model"]) == {"name", "label", "description"}
    assert set(d["metrics"]) == {"mae", "rmse", "mape", "backtest_months", "baseline_mae", "improvement_percent"}
    assert (d["target_month"], d["trained_from"], d["trained_to"]) == ("2027-01", "2026-07", "2026-12")
    assert (d["months_used"], d["months_with_data"], d["gap_months"]) == (6, 6, 0)
    assert [c["name"] for c in d["candidates"]] == ["last_month", "moving_average_3", "linear_trend"]


def test_money_is_always_a_two_decimal_string(client, user):
    import re
    history(user, SIX)
    d = get(client)
    amounts = [d["predicted_expenses"], d["typical_error"], d["range"]["low"], d["range"]["high"], d["metrics"]["mae"],
               d["metrics"]["rmse"], d["metrics"]["baseline_mae"], *[c["mae"] for c in d["candidates"]],
               *[h["actual"] for h in d["history"]], *[h["predicted"] for h in d["history"] if h["predicted"] is not None]]
    assert all(isinstance(a, str) and re.match(MONEY, a) for a in amounts)
    assert [h["actual"] for h in d["history"]] == SIX                       # exactly what was recorded
    assert Decimal(d["range"]["high"]) - Decimal(d["predicted_expenses"]) == Decimal(d["typical_error"])


def test_the_low_end_of_the_range_is_never_negative(client, user):
    history(user, [500, 3, 900, 2, 700, 1])
    d = get(client)
    assert Decimal(d["typical_error"]) > Decimal(d["predicted_expenses"]) and d["range"]["low"] == "0.00"


def test_transactions_in_a_month_are_added_up(client, user):
    history(user, SIX)
    Transaction.objects.bulk_create([spend(user, date(2026, 12, 1), "0.15", "Rent"), spend(user, date(2026, 12, 31), "0.25", "Shopping")])
    assert get(client)["history"][-1] == {**get(client)["history"][-1], "month": "2026-12", "actual": "1301.00"}


def test_income_and_the_unfinished_month_are_ignored(client, user):
    history(user, SIX)
    before = get(client)
    Transaction.objects.bulk_create([
        spend(user, date(2026, 11, 5), "50000.00", "Salary", "income"),
        spend(user, date(2027, 1, 1), "70000.00"), spend(user, TODAY, "70000.00")])
    assert get(client) == before


def test_empty_months_are_zero_and_reported(client, user):
    history(user, [100, 110, 0, 120, 130, 0, 140, 150])
    d = get(client)
    assert (d["months_used"], d["months_with_data"], d["gap_months"]) == (8, 6, 2)
    assert [h["actual"] for h in d["history"]][2] == "0.00"


def test_only_the_last_36_months_are_used(client, user):
    history(user, [5000] + [100 + i for i in range(36)])        # the 5000 is 37 months back
    d = get(client)
    assert (d["months_used"], d["trained_from"]) == (36, "2024-01")
    assert "5000.00" not in [h["actual"] for h in d["history"]]


def test_earliest_months_have_no_backtest_prediction(client, user):
    history(user, [1000 + 10 * i for i in range(12)])
    d = get(client)
    predicted = [h["predicted"] is not None for h in d["history"]]
    assert predicted == sorted(predicted) and predicted[0] is False       # training months first, then backtested ones
    assert sum(predicted) == d["metrics"]["backtest_months"] > 0


# ---------------- "this month" is the user's own month ----------------
@pytest.mark.parametrize("tz, target, last", [
    ("Asia/Kolkata", "2027-02", "2027-01"),            # already February there
    ("UTC", "2027-01", "2026-12"),
    ("America/New_York", "2027-01", "2026-12"),
])
def test_the_target_month_follows_the_users_timezone(client, user, monkeypatch, tz, target, last):
    from common.timeutils import user_today
    now = datetime(2027, 1, 31, 20, 0, tzinfo=timezone.utc)
    monkeypatch.setattr("apps.analytics.prediction.user_today", lambda u: user_today(u, now))
    user.profile.timezone = tz
    user.profile.save()
    history(user, [*SIX, "1400.00"], last=date(2027, 1, 1))
    d = get(client)
    assert (d["target_month"], d["trained_to"]) == (target, last)


def test_query_count_is_small_and_constant(client, user, django_assert_max_num_queries):
    history(user, [100 + i for i in range(36)])
    with django_assert_max_num_queries(3):
        get(client)
