from datetime import datetime, timezone as dt_tz
from decimal import Decimal

import pytest

from apps.budgets import services
from apps.budgets.models import Budget
from apps.notifications.models import Notification
from apps.transactions.models import Category, Transaction

URL = "/api/v1/budgets/"
pytestmark = pytest.mark.django_db


def cat(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def spend(user, category="Food", amount="10.00", date="2026-03-10", ctype="expense"):
    c = cat(category, ctype)
    return Transaction.objects.create(user=user, category=c, type=c.type, amount=amount, date=date, description="x")


def budget(user, category="Food", amount="100.00", month="2026-03-01"):
    return Budget.objects.create(user=user, category=cat(category) if category else None, amount=amount, month=month)


# ---------------- CRUD + validation ----------------
def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401
    assert api_client.get(URL + "summary/").status_code == 401


def test_create_category_and_overall_budget(client, user):
    r1 = client.post(URL, {"category": cat("Food").pk, "month": "2026-03", "amount": "500"}, format="json")
    r2 = client.post(URL, {"month": "2026-03", "amount": "3000"}, format="json")
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["month"] == "2026-03" and r1.json()["category_detail"]["name"] == "Food"
    assert r2.json()["category"] is None
    assert Budget.objects.get(pk=r1.json()["id"]).month.isoformat() == "2026-03-01"


@pytest.mark.parametrize("month", ["2026-03-17", "2026-03"])
def test_month_is_normalised_to_first_day(client, month):
    res = client.post(URL, {"month": month, "amount": "100"}, format="json")
    assert res.status_code == 201 and Budget.objects.get().month.isoformat() == "2026-03-01"


@pytest.mark.parametrize("month", ["", "March", "2026-13", "2026-00", "1999-01", "26-03"])
def test_invalid_month_rejected(client, month):
    res = client.post(URL, {"month": month, "amount": "100"}, format="json")
    assert res.status_code == 400 and "month" in res.json()["error"]["details"]


@pytest.mark.parametrize("amount", ["0", "-1", "abc", "0.001"])
def test_invalid_amount_rejected(client, amount):
    assert client.post(URL, {"month": "2026-03", "amount": amount}, format="json").status_code == 400


def test_duplicate_budgets_rejected(client, user):
    budget(user, "Food")
    budget(user, None, "3000")
    dup_cat = client.post(URL, {"category": cat("Food").pk, "month": "2026-03", "amount": "1"}, format="json")
    dup_all = client.post(URL, {"month": "2026-03", "amount": "1"}, format="json")
    assert dup_cat.status_code == 400 and dup_all.status_code == 400


def test_same_category_other_month_or_other_user_is_fine(client, other_client, other_user, user):
    budget(user, "Food")
    budget(other_user, "Food")
    assert client.post(URL, {"category": cat("Food").pk, "month": "2026-04", "amount": "1"}, format="json").status_code == 201


def test_only_expense_categories_allowed(client):
    res = client.post(URL, {"category": cat("Salary", "income").pk, "month": "2026-03", "amount": "100"}, format="json")
    assert res.status_code == 400 and "category" in res.json()["error"]["details"]


def test_cannot_budget_for_another_users_category(client, other_user):
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    res = client.post(URL, {"category": theirs.pk, "month": "2026-03", "amount": "100"}, format="json")
    assert res.status_code == 400 and res.json()["error"]["details"]["category"] == ["Invalid category."]


def test_can_budget_for_own_custom_category(client, user):
    mine = Category.objects.create(user=user, name="Pets", type="expense")
    assert client.post(URL, {"category": mine.pk, "month": "2026-03", "amount": "100"}, format="json").status_code == 201


def test_update_amount_only(client, user):
    b = budget(user)
    assert client.patch(f"{URL}{b.pk}/", {"amount": "250.00"}, format="json").json()["amount"] == "250.00"
    assert client.patch(f"{URL}{b.pk}/", {"month": "2026-04"}, format="json").status_code == 400
    assert client.patch(f"{URL}{b.pk}/", {"category": cat("Rent").pk}, format="json").status_code == 400
    b.refresh_from_db()
    assert b.category == cat("Food") and b.month.isoformat() == "2026-03-01"


def test_delete_budget(client, user):
    b = budget(user)
    assert client.delete(f"{URL}{b.pk}/").status_code == 204


def test_list_filters_by_month_and_validates_it(client, user):
    budget(user, "Food", month="2026-03-01")
    budget(user, "Food", month="2026-04-01")
    assert client.get(URL, {"month": "2026-04"}).json()["count"] == 1
    assert client.get(URL, {"month": "nope"}).status_code == 400


def test_isolation_between_users(client, other_user):
    theirs = budget(other_user)
    assert client.get(URL).json()["count"] == 0
    assert client.get(f"{URL}{theirs.pk}/").status_code == 404
    assert client.patch(f"{URL}{theirs.pk}/", {"amount": "1"}, format="json").status_code == 404
    assert client.delete(f"{URL}{theirs.pk}/").status_code == 404
    assert Budget.objects.filter(pk=theirs.pk).exists()


# ---------------- status maths ----------------
@pytest.mark.parametrize("spent,expected", [("0", "ok"), ("79.99", "ok"), ("80.00", "warning"), ("99.99", "warning"),
                                            ("100.00", "exceeded"), ("250", "exceeded")])
def test_budget_status_boundaries(spent, expected):
    assert services.budget_status(Decimal(spent), Decimal("100.00")) == expected


def test_status_has_no_rounding_error_on_awkward_amounts():
    assert services.budget_status(Decimal("26.68"), Decimal("33.35")) == "warning"  # 26.68 is exactly 80%
    assert services.budget_status(Decimal("26.67"), Decimal("33.35")) == "ok"      # 79.97%


# ---------------- summary ----------------
def get_summary(client, month="2026-03"):
    return client.get(URL + "summary/", {"month": month}).json()


def test_summary_computes_planned_vs_actual(client, user, other_user):
    budget(user, None, "1000.00")
    budget(user, "Food", "200.00")
    budget(user, "Rent", "500.00")
    spend(user, "Food", "150.00")
    spend(user, "Food", "10.50")
    spend(user, "Travel", "300.00")                     # counts toward overall, no category budget
    spend(user, "Salary", "9999.00", ctype="income")    # income is ignored
    spend(user, "Food", "77.00", date="2026-02-28")     # other months are ignored
    spend(user, "Food", "77.00", date="2026-04-01")
    spend(other_user, "Food", "5000.00")                # other users are ignored
    data = get_summary(client)
    assert data["month"] == "2026-03" and data["total_spent"] == "460.50"
    assert data["overall"]["spent"] == "460.50" and data["overall"]["remaining"] == "539.50"
    assert data["overall"]["percent_used"] == 46.1 and data["overall"]["status"] == "ok"
    food = next(c for c in data["categories"] if c["category"]["name"] == "Food")
    assert (food["spent"], food["remaining"], food["percent_used"], food["status"]) == ("160.50", "39.50", 80.3, "warning")
    rent = next(c for c in data["categories"] if c["category"]["name"] == "Rent")
    assert rent["spent"] == "0.00" and rent["status"] == "ok"


def test_summary_month_boundaries_are_inclusive(client, user):
    budget(user, "Food", "100.00")
    spend(user, "Food", "1.00", date="2026-03-01")
    spend(user, "Food", "2.00", date="2026-03-31")
    spend(user, "Food", "50.00", date="2026-04-01")
    assert get_summary(client)["categories"][0]["spent"] == "3.00"


def test_summary_december_rolls_over_year(client, user):
    budget(user, "Food", "100.00", "2026-12-01")
    spend(user, "Food", "10.00", date="2026-12-31")
    spend(user, "Food", "99.00", date="2027-01-01")
    assert get_summary(client, "2026-12")["categories"][0]["spent"] == "10.00"


def test_summary_exceeded_has_negative_remaining(client, user):
    budget(user, "Food", "100.00")
    spend(user, "Food", "130.00")
    row = get_summary(client)["categories"][0]
    assert row["status"] == "exceeded" and row["remaining"] == "-30.00" and row["percent_used"] == 130.0


def test_summary_without_budgets(client):
    data = get_summary(client)
    assert data["overall"] is None and data["categories"] == []


def test_summary_only_shows_own_budgets(client, other_user):
    budget(other_user, "Food")
    assert get_summary(client)["categories"] == []


def test_summary_query_count_is_constant(client, user, django_assert_max_num_queries):
    for name in ("Food", "Rent", "Travel", "Bills", "Education"):
        budget(user, name)
        spend(user, name, "5.00")
    with django_assert_max_num_queries(4):
        assert client.get(URL + "summary/", {"month": "2026-03"}).status_code == 200


def test_current_month_uses_the_users_timezone(user):
    user.profile.timezone = "Asia/Kolkata"
    user.profile.save()
    late_utc = datetime(2026, 3, 31, 20, 0, tzinfo=dt_tz.utc)  # already April 1st in India
    assert services.current_month(user, late_utc).isoformat() == "2026-04-01"
    user.profile.timezone = "UTC"
    user.profile.save()
    assert services.current_month(user, late_utc).isoformat() == "2026-03-01"


# ---------------- alerts ----------------
def alerts(user):
    return list(Notification.objects.filter(user=user).order_by("id").values_list("type", flat=True))


def test_warning_fires_once_at_80_percent(user):
    budget(user, "Food", "100.00")
    spend(user, "Food", "79.00")
    assert alerts(user) == []
    spend(user, "Food", "1.00")                         # exactly 80%
    assert alerts(user) == ["budget_warning"]
    spend(user, "Food", "5.00")
    spend(user, "Food", "5.00")
    assert alerts(user) == ["budget_warning"]            # still once


def test_exceeded_fires_once_at_100_percent(user):
    budget(user, "Food", "100.00")
    spend(user, "Food", "85.00")
    spend(user, "Food", "15.00")                        # exactly 100%
    assert alerts(user) == ["budget_warning", "budget_exceeded"]
    spend(user, "Food", "50.00")
    assert alerts(user) == ["budget_warning", "budget_exceeded"]


def test_jumping_straight_past_the_limit_sends_only_exceeded(user):
    budget(user, "Food", "100.00")
    spend(user, "Food", "150.00")
    assert alerts(user) == ["budget_exceeded"]


def test_alert_content_is_useful(user):
    b = budget(user, "Food", "100.00")
    spend(user, "Food", "90.00")
    n = Notification.objects.get(user=user)
    assert "Food" in n.title and "90" in n.title
    assert "March 2026" in n.message and "USD 90.00 of 100.00" in n.message
    assert n.metadata["budget_id"] == b.id and n.metadata["category_id"] == cat("Food").pk and n.is_read is False


def test_overall_budget_alerts_on_total_spending(user):
    budget(user, None, "100.00")
    spend(user, "Food", "50.00")
    spend(user, "Travel", "35.00")
    assert alerts(user) == ["budget_warning"]
    assert "overall monthly budget" in Notification.objects.get().message


def test_category_and_overall_alert_independently(user):
    budget(user, None, "1000.00")
    budget(user, "Food", "100.00")
    spend(user, "Food", "100.00")
    assert alerts(user) == ["budget_exceeded"]           # only the Food budget is affected


def test_other_categories_and_income_and_other_months_do_not_trigger(user):
    budget(user, "Food", "100.00")
    spend(user, "Rent", "500.00")
    spend(user, "Salary", "500.00", ctype="income")
    spend(user, "Food", "500.00", date="2026-04-10")
    assert alerts(user) == []


def test_other_users_spending_does_not_trigger_my_alerts(user, other_user):
    budget(user, "Food", "100.00")
    spend(other_user, "Food", "500.00")
    assert alerts(user) == [] and alerts(other_user) == []


def test_budget_created_below_current_spending_alerts_immediately(client, user):
    spend(user, "Food", "120.00")
    client.post(URL, {"category": cat("Food").pk, "month": "2026-03", "amount": "100"}, format="json")
    assert alerts(user) == ["budget_exceeded"]


def test_lowering_a_budget_alerts_and_raising_it_does_not_repeat(client, user):
    b = budget(user, "Food", "1000.00")
    spend(user, "Food", "100.00")
    client.patch(f"{URL}{b.pk}/", {"amount": "110"}, format="json")       # now 90.9%
    assert alerts(user) == ["budget_warning"]
    client.patch(f"{URL}{b.pk}/", {"amount": "105"}, format="json")       # same level -> no duplicate
    assert alerts(user) == ["budget_warning"]


def test_deleting_and_re_adding_spending_does_not_repeat_alerts(user):
    budget(user, "Food", "100.00")
    t = spend(user, "Food", "90.00")
    t.delete()
    spend(user, "Food", "90.00")
    assert alerts(user) == ["budget_warning"]


def test_each_month_has_its_own_alerts(user):
    budget(user, "Food", "100.00", "2026-03-01")
    budget(user, "Food", "100.00", "2026-04-01")
    spend(user, "Food", "90.00", "2026-03-10")
    spend(user, "Food", "90.00", "2026-04-10")
    assert alerts(user) == ["budget_warning", "budget_warning"]


def test_alert_failure_never_breaks_the_transaction(client, user, monkeypatch):
    budget(user, "Food", "10.00")
    monkeypatch.setattr("apps.budgets.services.notify", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    res = client.post("/api/v1/transactions/", {"type": "expense", "category": cat("Food").pk, "amount": "50.00",
                                                "description": "x", "date": "2026-03-10"}, format="json")
    assert res.status_code == 201 and Transaction.objects.count() == 1


def test_alerts_triggered_through_the_transactions_api(client, user):
    budget(user, "Food", "100.00")
    client.post("/api/v1/transactions/", {"type": "expense", "category": cat("Food").pk, "amount": "85.00",
                                          "description": "Groceries", "date": "2026-03-10"}, format="json")
    assert alerts(user) == ["budget_warning"]


def test_duplicate_budget_messages_are_readable(client, user):
    budget(user, "Food")
    budget(user, None, "3000")
    cat_msg = client.post(URL, {"category": cat("Food").pk, "month": "2026-03", "amount": "1"}, format="json").json()["error"]["details"]["non_field_errors"][0]
    all_msg = client.post(URL, {"month": "2026-03", "amount": "1"}, format="json").json()["error"]["details"]["non_field_errors"][0]
    assert cat_msg == "A budget for Food already exists for March 2026."
    assert all_msg == "An overall budget already exists for March 2026."
