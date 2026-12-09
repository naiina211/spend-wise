import csv
import io
from decimal import Decimal

import pytest

from apps.transactions.models import Category, Transaction

URL = "/api/v1/transactions/"
pytestmark = pytest.mark.django_db


def cat(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def payload(**over):
    data = {"type": "expense", "category": cat("Food").pk, "amount": "250.50", "description": "Lunch",
            "date": "2026-03-10", "payment_method": "upi", "notes": ""}
    data.update(over)
    return data


def tx(user, category="Food", amount="10.00", date="2026-03-10", description="item", **kw):
    c = cat(category, kw.pop("ctype", "expense"))
    return Transaction.objects.create(user=user, category=c, type=c.type, amount=amount, date=date,
                                      description=description, **kw)


# ---------- auth + isolation ----------
def test_requires_authentication(api_client):
    for method in (api_client.get, api_client.post):
        assert method(URL).status_code == 401
    assert api_client.get(URL + "export/").status_code == 401


def test_list_returns_only_own_transactions(client, user, other_user):
    mine, theirs = tx(user, description="mine"), tx(other_user, description="theirs")
    data = client.get(URL).json()
    assert data["count"] == 1 and data["results"][0]["id"] == mine.pk


def test_cannot_read_edit_or_delete_other_users_transaction(client, other_user):
    theirs = tx(other_user)
    assert client.get(f"{URL}{theirs.pk}/").status_code == 404
    assert client.patch(f"{URL}{theirs.pk}/", {"description": "pwned"}, format="json").status_code == 404
    assert client.delete(f"{URL}{theirs.pk}/").status_code == 404
    theirs.refresh_from_db()
    assert theirs.description == "item"


def test_cannot_assign_transaction_to_another_user(client, user, other_user):
    res = client.post(URL, payload(user=other_user.pk), format="json")
    assert res.status_code == 201
    assert Transaction.objects.get(pk=res.json()["id"]).user == user


def test_cannot_use_another_users_custom_category(client, other_user):
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    res = client.post(URL, payload(category=theirs.pk), format="json")
    assert res.status_code == 400 and res.json()["error"]["details"]["category"] == ["Invalid category."]


def test_cannot_move_own_transaction_to_another_users_category(client, user, other_user):
    mine = tx(user)
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    assert client.patch(f"{URL}{mine.pk}/", {"category": theirs.pk}, format="json").status_code == 400


# ---------- create / update / delete ----------
def test_create_returns_full_object(client, user):
    res = client.post(URL, payload(), format="json")
    assert res.status_code == 201
    body = res.json()
    assert body["amount"] == "250.50" and body["category_detail"]["name"] == "Food"
    t = Transaction.objects.get(pk=body["id"])
    assert t.user == user and t.amount == Decimal("250.50")


def test_can_use_own_custom_category(client, user):
    mine = Category.objects.create(user=user, name="Pets", type="expense")
    assert client.post(URL, payload(category=mine.pk), format="json").status_code == 201


@pytest.mark.parametrize("amount", ["0", "-5", "0.001", "abc", "", "10000000000.00"])
def test_invalid_amounts_rejected(client, amount):
    res = client.post(URL, payload(amount=amount), format="json")
    assert res.status_code == 400 and "amount" in res.json()["error"]["details"]


def test_type_must_match_category_type(client):
    res = client.post(URL, payload(type="income"), format="json")  # Food is an expense category
    assert res.status_code == 400 and "category" in res.json()["error"]["details"]


@pytest.mark.parametrize("field,value", [("date", "not-a-date"), ("description", "   "), ("type", "gift"),
                                         ("payment_method", "bitcoin"), ("description", "x" * 256)])
def test_field_validation(client, field, value):
    assert client.post(URL, payload(**{field: value}), format="json").status_code == 400


def test_missing_required_fields(client):
    res = client.post(URL, {}, format="json")
    assert res.status_code == 400
    assert {"type", "category", "amount", "description", "date"} <= set(res.json()["error"]["details"])


def test_update_and_delete(client, user):
    t = tx(user)
    res = client.patch(f"{URL}{t.pk}/", {"amount": "99.99", "notes": "edited"}, format="json")
    assert res.status_code == 200 and res.json()["amount"] == "99.99"
    assert client.delete(f"{URL}{t.pk}/").status_code == 204
    assert not Transaction.objects.filter(pk=t.pk).exists()


def test_changing_type_without_changing_category_is_rejected(client, user):
    t = tx(user)
    assert client.patch(f"{URL}{t.pk}/", {"type": "income"}, format="json").status_code == 400


def test_db_rejects_non_positive_amount(user):
    from django.db import IntegrityError, transaction

    with pytest.raises(IntegrityError), transaction.atomic():
        tx(user, amount="0.00")


# ---------- list: pagination, filter, search, sort ----------
def test_pagination(client, user):
    for i in range(25):
        tx(user, description=f"t{i}")
    first = client.get(URL).json()
    assert first["count"] == 25 and len(first["results"]) == 20 and first["next"]
    assert len(client.get(URL, {"page": 2}).json()["results"]) == 5
    assert len(client.get(URL, {"page_size": 5}).json()["results"]) == 5
    assert len(client.get(URL, {"page_size": 5000}).json()["results"]) == 25  # capped at 100


@pytest.fixture
def sample(user):
    tx(user, "Food", "100.00", "2026-01-05", "Groceries", payment_method="cash", notes="weekly shop")
    tx(user, "Rent", "5000.00", "2026-02-01", "February rent", payment_method="bank_transfer")
    tx(user, "Food", "40.00", "2026-02-14", "Dinner out", payment_method="credit_card")
    tx(user, "Salary", "9000.00", "2026-02-28", "Salary", ctype="income", payment_method="bank_transfer")


def descs(res):
    return [r["description"] for r in res.json()["results"]]


def test_default_order_is_newest_first(client, sample):
    assert descs(client.get(URL)) == ["Salary", "Dinner out", "February rent", "Groceries"]


def test_filter_by_type_category_payment_method(client, sample):
    assert descs(client.get(URL, {"type": "income"})) == ["Salary"]
    assert set(descs(client.get(URL, {"category": cat("Food").pk}))) == {"Groceries", "Dinner out"}
    assert descs(client.get(URL, {"payment_method": "cash"})) == ["Groceries"]


def test_filter_by_date_range_is_inclusive(client, sample):
    res = client.get(URL, {"date_from": "2026-02-01", "date_to": "2026-02-14"})
    assert set(descs(res)) == {"February rent", "Dinner out"}


def test_filter_by_amount_range(client, sample):
    assert set(descs(client.get(URL, {"min_amount": "100", "max_amount": "5000"}))) == {"Groceries", "February rent"}


def test_combined_filters(client, sample):
    res = client.get(URL, {"type": "expense", "date_from": "2026-02-01", "category": cat("Food").pk})
    assert descs(res) == ["Dinner out"]


def test_invalid_filter_values_return_400(client):
    assert client.get(URL, {"date_from": "yesterday"}).status_code == 400
    assert client.get(URL, {"min_amount": "lots"}).status_code == 400


def test_filtering_by_foreign_or_unknown_category_leaks_nothing(client, sample, other_user):
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    for cid in (theirs.pk, 999999):
        res = client.get(URL, {"category": cid})
        assert res.status_code == 200 and res.json()["count"] == 0


@pytest.mark.parametrize("term,expected", [("groc", {"Groceries"}), ("WEEKLY", {"Groceries"}), ("rent", {"February rent"}),
                                           ("salary", {"Salary"}), ("zzz", set())])
def test_search_covers_description_notes_and_category(client, sample, term, expected):
    assert set(descs(client.get(URL, {"search": term}))) == expected


@pytest.mark.parametrize("ordering,first", [("amount", "Dinner out"), ("-amount", "Salary"),
                                            ("date", "Groceries"), ("-date", "Salary")])
def test_sorting(client, sample, ordering, first):
    assert descs(client.get(URL, {"ordering": ordering}))[0] == first


def test_search_cannot_reach_other_users_rows(client, sample, other_user):
    tx(other_user, description="Groceries secret")
    assert descs(client.get(URL, {"search": "secret"})) == []


def test_list_query_count_does_not_grow_with_rows(client, user, django_assert_max_num_queries):
    for i in range(20):
        tx(user, description=f"t{i}")
    with django_assert_max_num_queries(4):  # count + page (JOINed category); no per-row queries
        assert client.get(URL).status_code == 200


# ---------- CSV export ----------
def read_csv(res):
    return list(csv.reader(io.StringIO(b"".join(res.streaming_content).decode())))


def test_csv_export_contents_and_headers(client, sample, other_user):
    tx(other_user, description="not mine")
    res = client.get(URL + "export/")
    assert res.status_code == 200 and res["Content-Type"].startswith("text/csv")
    assert "attachment" in res["Content-Disposition"] and ".csv" in res["Content-Disposition"]
    rows = read_csv(res)
    assert rows[0] == ["Date", "Type", "Category", "Description", "Amount", "Payment method", "Notes"]
    assert len(rows) == 5 and all("not mine" not in r for r in rows)
    assert rows[1][:5] == ["2026-02-28", "income", "Salary", "Salary", "9000.00"]


def test_csv_export_honors_filters(client, sample):
    rows = read_csv(client.get(URL + "export/", {"type": "income"}))
    assert len(rows) == 2


def test_csv_export_blocks_formula_injection(client, user):
    tx(user, description="=HYPERLINK(\"http://evil\",\"x\")", notes="@cmd")
    row = read_csv(client.get(URL + "export/"))[1]
    assert row[3].startswith("'=") and row[6].startswith("'@")
