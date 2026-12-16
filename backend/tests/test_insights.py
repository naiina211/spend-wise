import pytest

from apps.budgets.models import Budget
from apps.transactions.models import Category, Transaction

pytestmark = pytest.mark.django_db
URL = "/api/v1/insights/"


def cat(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def tx(user, name, amount, date, ctype="expense"):
    c = cat(name, ctype)
    Transaction.objects.create(user=user, category=c, type=ctype, amount=amount, date=date, description="x")


def insights(client, **params):
    res = client.get(URL, {"month": "2026-03", **params})
    assert res.status_code == 200
    return res.json()["results"]


def messages(client, **params):
    return [i["message"] for i in insights(client, **params)]


def test_no_data_means_no_insights(client):
    assert insights(client) == []


def test_category_increase_compared_to_last_month(client, user):
    tx(user, "Food", "1000", "2026-02-10"); tx(user, "Rent", "5000", "2026-02-03")
    tx(user, "Food", "1180", "2026-03-10"); tx(user, "Rent", "5000", "2026-03-03")
    msgs = messages(client)
    assert "Your Food expenses increased by 18% compared to last month." in msgs
    assert not any("Rent expenses" in m for m in msgs)                 # unchanged -> nothing to say
    item = next(i for i in insights(client) if i["type"] == "category_change")
    assert item["severity"] == "warning" and item["data"] == {"category": "Food", "change_percent": 18.0}


def test_tiny_changes_and_tiny_categories_are_ignored(client, user):
    tx(user, "Food", "1000", "2026-02-10"); tx(user, "Rent", "5000", "2026-02-03"); tx(user, "Others", "10", "2026-02-04")
    tx(user, "Food", "1050", "2026-03-10"); tx(user, "Rent", "5000", "2026-03-03"); tx(user, "Others", "20", "2026-03-04")
    msgs = messages(client)                                            # Food +5%, Others +100% but only 10 on 6010
    assert not any("increased" in m or "decreased" in m for m in msgs)


def test_category_decrease_is_reported_as_positive(client, user):
    tx(user, "Food", "1000", "2026-02-10"); tx(user, "Rent", "5000", "2026-02-03")
    tx(user, "Food", "700", "2026-03-10"); tx(user, "Rent", "5000", "2026-03-03")
    item = next(i for i in insights(client) if i["type"] == "category_change")
    assert item["severity"] == "positive" and item["message"] == "Your Food expenses decreased by 30% compared to last month."


def test_no_comparison_insights_without_last_month(client, user):
    tx(user, "Food", "500", "2026-03-10")
    assert not any(i["type"] == "category_change" for i in insights(client))


def test_highest_spending_category(client, user):
    tx(user, "Shopping", "400", "2026-03-10"); tx(user, "Food", "100", "2026-03-11")
    assert "Shopping is your highest spending category (80% of this month's expenses)." in messages(client)


@pytest.mark.parametrize("spent,severity,text", [
    ("400", None, None),                                                # under 50%: stay quiet
    ("750", "info", "You have spent 75% of your monthly budget."),
    ("850", "warning", "You have spent 85% of your monthly budget."),
    ("1200", "danger", "You've exceeded your monthly budget by USD 200.00."),
])
def test_overall_budget_insights(client, user, spent, severity, text):
    Budget.objects.create(user=user, category=None, month="2026-03-01", amount="1000.00")
    tx(user, "Rent", spent, "2026-03-03")
    found = [i for i in insights(client) if i["type"] == "budget"]
    if severity is None:
        assert found == []
    else:
        assert (found[0]["severity"], found[0]["message"]) == (severity, text)


def test_category_budget_insights(client, user):
    Budget.objects.create(user=user, category=cat("Food"), month="2026-03-01", amount="100.00")
    Budget.objects.create(user=user, category=cat("Shopping"), month="2026-03-01", amount="100.00")
    tx(user, "Food", "120", "2026-03-05"); tx(user, "Shopping", "85", "2026-03-06")
    msgs = messages(client)
    assert "You've exceeded your Food budget by USD 20.00." in msgs
    assert "You have used 85% of your Shopping budget." in msgs


@pytest.mark.parametrize("expenses,severity,text", [
    ("700", "positive", "You've saved 30% of your income this month."),
    ("900", "info", "You've saved 10% of your income this month. A common rule of thumb is 20%."),
    ("1200", "warning", "You've spent more than you earned this month (spending is 120% of income)."),
])
def test_savings_insights(client, user, expenses, severity, text):
    tx(user, "Salary", "1000", "2026-03-01", "income"); tx(user, "Rent", expenses, "2026-03-03")
    item = next(i for i in insights(client) if i["type"] == "savings")
    assert (item["severity"], item["message"]) == (severity, text)


def test_no_savings_insight_without_income(client, user):
    tx(user, "Rent", "500", "2026-03-03")
    assert not any(i["type"] == "savings" for i in insights(client))


def test_reduce_discretionary_spending(client, user):
    tx(user, "Salary", "1000", "2026-03-01", "income"); tx(user, "Entertainment", "400", "2026-03-05"); tx(user, "Food", "500", "2026-03-06")
    assert "You could save more by reducing entertainment expenses (44% of your spending this month)." in messages(client)


def test_no_nagging_when_already_saving_enough_or_category_is_essential(client, user):
    tx(user, "Salary", "1000", "2026-03-01", "income"); tx(user, "Entertainment", "300", "2026-03-05"); tx(user, "Food", "400", "2026-03-06")
    assert not any(i["type"] == "reduce_spending" for i in insights(client))      # saving 30%
    tx(user, "Rent", "2000", "2026-03-07")                                       # now overspending, but Rent is essential
    assert all(i["data"].get("category") != "Rent" for i in insights(client) if i["type"] == "reduce_spending")


def test_most_urgent_insights_come_first_and_limit_works(client, user):
    Budget.objects.create(user=user, category=cat("Food"), month="2026-03-01", amount="100.00")
    tx(user, "Salary", "1000", "2026-03-01", "income"); tx(user, "Food", "300", "2026-03-05"); tx(user, "Rent", "100", "2026-03-06")
    items = insights(client)
    assert items[0]["severity"] == "danger" and len(items) > 1
    assert len(insights(client, limit=1)) == 1


def test_insights_only_use_own_data(client, other_user):
    tx(other_user, "Food", "5000", "2026-03-05"); tx(other_user, "Salary", "100", "2026-03-01", "income")
    assert insights(client) == []


def test_insights_reject_bad_month(client):
    assert client.get(URL, {"month": "x"}).status_code == 400
