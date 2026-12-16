import csv
import io

import pytest

from apps.budgets import services as budget_services
from apps.budgets.models import Budget
from apps.transactions.models import Category, Transaction

pytestmark = pytest.mark.django_db
B = "/api/v1"


def cat(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def tx(user, category, amount, date, ctype="expense", description="x"):
    c = category if isinstance(category, Category) else cat(category, ctype)
    return Transaction.objects.create(user=user, category=c, type=c.type, amount=amount, date=date, description=description)


@pytest.fixture
def data(user, other_user):
    """March 2026: income 6000, expenses 2500.  February 2026: income 5000, expenses 1900."""
    tx(user, "Salary", "5000.00", "2026-03-01", "income", "March salary")
    tx(user, "Freelancing", "1000.00", "2026-03-15", "income")
    tx(user, "Rent", "1500.00", "2026-03-03")
    tx(user, "Food", "300.00", "2026-03-05")
    tx(user, "Food", "200.00", "2026-03-20")
    tx(user, "Shopping", "500.00", "2026-03-22", description="Latest")
    tx(user, "Salary", "5000.00", "2026-02-01", "income")
    tx(user, "Rent", "1500.00", "2026-02-03")
    tx(user, "Food", "400.00", "2026-02-10")
    tx(other_user, "Salary", "99999.00", "2026-03-01", "income")   # must never leak into jane's numbers
    tx(other_user, "Food", "88888.00", "2026-03-02")


ENDPOINTS = ["/dashboard/summary/", "/insights/", "/analytics/income-vs-expense/", "/analytics/category-breakdown/",
             "/analytics/weekly-trend/", "/analytics/monthly-comparison/", "/analytics/savings-trend/",
             "/analytics/report/export/"]


@pytest.mark.parametrize("path", ENDPOINTS)
def test_every_endpoint_requires_authentication(api_client, path):
    assert api_client.get(B + path).status_code == 401


# ---------------- dashboard ----------------
def dash(client, month="2026-03"):
    return client.get(f"{B}/dashboard/summary/", {"month": month}).json()


def test_dashboard_numbers(client, data):
    d = dash(client)
    assert (d["month"], d["currency"]) == ("2026-03", "USD")
    assert (d["income"], d["expenses"], d["balance"], d["savings_percent"]) == ("6000.00", "2500.00", "3500.00", 58.3)
    assert d["comparison"]["previous_month"] == "2026-02"
    assert d["comparison"]["expenses"] == {"current": "2500.00", "previous": "1900.00", "change_percent": 31.6}
    assert d["comparison"]["income"] == {"current": "6000.00", "previous": "5000.00", "change_percent": 20.0}


def test_dashboard_top_categories_sorted_with_percentages(client, data):
    top = dash(client)["top_categories"]
    assert [(t["category"]["name"], t["total"], t["percent"]) for t in top] == [
        ("Rent", "1500.00", 60.0), ("Food", "500.00", 20.0), ("Shopping", "500.00", 20.0)]


def test_dashboard_recent_transactions_are_own_and_newest_first(client, data):
    recent = dash(client)["recent_transactions"]
    assert len(recent) == 5 and recent[0]["description"] == "Latest"
    assert all(r["amount"] not in ("99999.00", "88888.00") for r in recent)


def test_dashboard_includes_budget_utilisation(client, user, data):
    Budget.objects.create(user=user, category=None, month="2026-03-01", amount="3000.00")
    Budget.objects.create(user=user, category=cat("Food"), month="2026-03-01", amount="450.00")
    Budget.objects.create(user=user, category=cat("Shopping"), month="2026-03-01", amount="600.00")
    d = dash(client)["budget"]
    assert d["overall"]["spent"] == "2500.00" and d["overall"]["percent_used"] == 83.3 and d["overall"]["status"] == "warning"
    assert d["categories_exceeded"] == 1 and d["categories_at_risk"] == 1   # Food 111%, Shopping 83%


def test_dashboard_for_a_brand_new_user_is_empty_not_an_error(client):
    d = dash(client)
    assert d["income"] == d["expenses"] == d["balance"] == "0.00"
    assert d["savings_percent"] is None and d["top_categories"] == [] and d["recent_transactions"] == []
    assert d["comparison"]["expenses"]["change_percent"] is None and d["insights"] == []


def test_savings_percent_edge_cases(client, user):
    tx(user, "Food", "50.00", "2026-03-05")
    assert dash(client)["savings_percent"] is None                    # no income -> undefined, not 0 or an error
    tx(user, "Salary", "100.00", "2026-03-01", "income")
    assert dash(client)["savings_percent"] == 50.0
    tx(user, "Rent", "100.00", "2026-03-02")
    assert dash(client)["savings_percent"] == -50.0                   # overspending shows as negative


def test_dashboard_default_month_is_the_current_month(client, user):
    from apps.budgets.services import current_month
    res = client.get(f"{B}/dashboard/summary/").json()
    assert res["month"] == current_month(user).strftime("%Y-%m")


def test_dashboard_rejects_bad_month(client):
    assert client.get(f"{B}/dashboard/summary/", {"month": "March"}).status_code == 400


def test_dashboard_query_count_is_bounded(client, user, data, django_assert_max_num_queries):
    Budget.objects.create(user=user, category=cat("Food"), month="2026-03-01", amount="450.00")
    with django_assert_max_num_queries(14):
        assert client.get(f"{B}/dashboard/summary/", {"month": "2026-03"}).status_code == 200


# ---------------- charts ----------------
def get(client, path, **params):
    return client.get(f"{B}/analytics/{path}/", params)


def test_income_vs_expense_fills_gaps_and_ignores_other_users(client, data):
    res = get(client, "income-vs-expense", date_from="2026-01-01", date_to="2026-03-31").json()
    assert res["results"] == [
        {"month": "2026-01", "income": "0.00", "expenses": "0.00", "savings": "0.00"},
        {"month": "2026-02", "income": "5000.00", "expenses": "1900.00", "savings": "3100.00"},
        {"month": "2026-03", "income": "6000.00", "expenses": "2500.00", "savings": "3500.00"}]


def test_range_edges_count_only_dates_inside_the_range(client, data):
    res = get(client, "income-vs-expense", date_from="2026-03-10", date_to="2026-03-31").json()["results"]
    assert res == [{"month": "2026-03", "income": "1000.00", "expenses": "700.00", "savings": "300.00"}]


def test_default_range_is_last_six_months(client, user):
    from apps.budgets.services import current_month
    from common.timeutils import add_months
    res = get(client, "income-vs-expense").json()["results"]
    now = current_month(user)
    assert len(res) == 6 and res[-1]["month"] == now.strftime("%Y-%m") and res[0]["month"] == add_months(now, -5).strftime("%Y-%m")


@pytest.mark.parametrize("params", [{"date_from": "2026-04-01", "date_to": "2026-03-01"}, {"date_from": "nope"},
                                    {"date_from": "2015-01-01", "date_to": "2026-03-01"}])
def test_invalid_ranges_rejected(client, params):
    assert get(client, "income-vs-expense", **params).status_code == 400


def test_category_breakdown(client, data):
    res = get(client, "category-breakdown", date_from="2026-03-01", date_to="2026-03-31").json()
    assert res["total"] == "2500.00" and res["type"] == "expense"
    assert [(r["category"]["name"], r["total"], r["count"], r["percent"]) for r in res["results"]] == [
        ("Rent", "1500.00", 1, 60.0), ("Food", "500.00", 2, 20.0), ("Shopping", "500.00", 1, 20.0)]


def test_category_breakdown_income_and_limit(client, data):
    income = get(client, "category-breakdown", date_from="2026-03-01", date_to="2026-03-31", type="income").json()
    assert [(r["category"]["name"], r["percent"]) for r in income["results"]] == [("Salary", 83.3), ("Freelancing", 16.7)]
    top = get(client, "category-breakdown", date_from="2026-03-01", date_to="2026-03-31", limit=1).json()
    assert len(top["results"]) == 1 and top["total"] == "2500.00"     # percentages stay relative to the whole
    assert get(client, "category-breakdown", limit=0).status_code == 400
    assert get(client, "category-breakdown", type="gift").status_code == 400


def test_weekly_trend_uses_monday_weeks_and_fills_gaps(client, data):
    res = get(client, "weekly-trend", date_from="2026-03-02", date_to="2026-03-22").json()["results"]
    assert [(r["week_start"], r["income"], r["expenses"]) for r in res] == [
        ("2026-03-02", "0.00", "1800.00"), ("2026-03-09", "1000.00", "0.00"), ("2026-03-16", "0.00", "700.00")]


def test_weekly_trend_mid_week_start_only_counts_in_range(client, data):
    res = get(client, "weekly-trend", date_from="2026-03-04", date_to="2026-03-08").json()["results"]
    assert res == [{"week_start": "2026-03-02", "income": "0.00", "expenses": "300.00"}]


def test_monthly_comparison(client, data):
    res = get(client, "monthly-comparison", date_from="2026-01-01", date_to="2026-03-31").json()["results"]
    assert res == [
        {"month": "2026-01", "expenses": "0.00", "change_amount": None, "change_percent": None},
        {"month": "2026-02", "expenses": "1900.00", "change_amount": "1900.00", "change_percent": None},
        {"month": "2026-03", "expenses": "2500.00", "change_amount": "600.00", "change_percent": 31.6}]


def test_savings_trend_with_running_total(client, data):
    res = get(client, "savings-trend", date_from="2026-01-01", date_to="2026-03-31").json()["results"]
    assert [(r["month"], r["savings"], r["savings_percent"], r["cumulative_savings"]) for r in res] == [
        ("2026-01", "0.00", None, "0.00"), ("2026-02", "3100.00", 62.0, "3100.00"), ("2026-03", "3500.00", 58.3, "6600.00")]


def test_charts_for_a_user_with_no_data(client):
    for path in ("income-vs-expense", "weekly-trend", "monthly-comparison", "savings-trend", "category-breakdown"):
        res = get(client, path)
        assert res.status_code == 200 and "results" in res.json()


# ---------------- CSV report ----------------
def parse(res):
    return list(csv.reader(io.StringIO(res.content.decode())))


def test_report_export_contents(client, data):
    res = get(client, "report/export", date_from="2026-02-01", date_to="2026-03-31")
    assert res.status_code == 200 and res["Content-Type"].startswith("text/csv") and "attachment" in res["Content-Disposition"]
    rows = parse(res)
    assert rows[0][0] == "SpendWise financial report" and "2026-02-01 to 2026-03-31" in rows[0][1]
    assert ["2026-02", "5000.00", "1900.00", "3100.00", "62.0"] in rows
    assert ["2026-03", "6000.00", "2500.00", "3500.00", "58.3"] in rows
    assert ["Rent", "3000.00", "2", "68.2"] in rows
    assert not any("99999" in cell or "88888" in cell for row in rows for cell in row)


def test_report_export_blocks_formula_injection(client, user):
    evil = Category.objects.create(user=user, name='=HYPERLINK("http://evil")', type="expense")
    tx(user, evil, "10.00", "2026-03-05")
    rows = parse(get(client, "report/export", date_from="2026-03-01", date_to="2026-03-31"))
    assert any(row and row[0].startswith("'=") for row in rows)


def test_money_never_leaks_as_float(client, data):
    d = dash(client)
    for key in ("income", "expenses", "balance"):
        assert isinstance(d[key], str)
