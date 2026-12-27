from datetime import date

import pytest

from apps.transactions.models import Category, Transaction

URL = "/api/v1/categories/"
pytestmark = pytest.mark.django_db


def system(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def make_tx(user, category, **kw):
    return Transaction.objects.create(user=user, category=category, type=category.type, amount="10.00",
                                      description="x", date="2026-01-15", **kw)


def test_default_categories_are_seeded():
    assert Category.objects.filter(user__isnull=True, type="expense").count() == 10
    assert Category.objects.filter(user__isnull=True, type="income").count() == 6
    names = set(Category.objects.filter(user__isnull=True, type="expense").values_list("name", flat=True))
    assert {"Food", "Rent", "Others"} <= names


def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401


def test_list_shows_system_plus_own_only(client, other_client, user, other_user):
    Category.objects.create(user=user, name="Pets", type="expense")
    Category.objects.create(user=other_user, name="Secret", type="expense")
    rows = client.get(URL).json()
    names = {r["name"] for r in rows}
    assert "Pets" in names and "Food" in names and "Secret" not in names
    assert next(r for r in rows if r["name"] == "Food")["is_system"] is True
    assert next(r for r in rows if r["name"] == "Pets")["is_system"] is False


def test_filter_by_type(client):
    rows = client.get(URL, {"type": "income"}).json()
    assert rows and all(r["type"] == "income" for r in rows)


def test_create_custom_category(client, user):
    res = client.post(URL, {"name": "  Pets ", "type": "expense", "icon": "paw-print", "color": "#112233"}, format="json")
    assert res.status_code == 201
    cat = Category.objects.get(pk=res.json()["id"])
    assert cat.user == user and cat.name == "Pets"


def test_client_cannot_create_system_category_or_assign_owner(client, other_user):
    res = client.post(URL, {"name": "Hack", "type": "expense", "user": other_user.pk}, format="json")
    assert res.status_code == 201
    assert Category.objects.get(pk=res.json()["id"]).user != other_user


@pytest.mark.parametrize("name", ["pets", "PETS", "food", "FOOD"])
def test_duplicate_names_rejected_case_insensitively(client, user, name):
    Category.objects.create(user=user, name="Pets", type="expense")
    res = client.post(URL, {"name": name, "type": "expense"}, format="json")
    assert res.status_code == 400 and "name" in res.json()["error"]["details"]


def test_same_name_allowed_for_other_type_and_other_user(client, other_client, other_user):
    Category.objects.create(user=other_user, name="Pets", type="expense")
    assert client.post(URL, {"name": "Pets", "type": "expense"}, format="json").status_code == 201
    assert client.post(URL, {"name": "Pets", "type": "income"}, format="json").status_code == 201


def test_invalid_color_rejected(client):
    assert client.post(URL, {"name": "X", "type": "expense", "color": "red"}, format="json").status_code == 400


def test_system_categories_are_read_only(client):
    food = system("Food")
    assert client.patch(f"{URL}{food.pk}/", {"name": "Hacked"}, format="json").status_code == 403
    assert client.delete(f"{URL}{food.pk}/").status_code == 403
    food.refresh_from_db()
    assert food.name == "Food"


def test_other_users_category_is_invisible(client, other_user):
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    assert client.get(f"{URL}{theirs.pk}/").status_code == 404
    assert client.patch(f"{URL}{theirs.pk}/", {"name": "x"}, format="json").status_code == 404
    assert client.delete(f"{URL}{theirs.pk}/").status_code == 404
    assert Category.objects.filter(pk=theirs.pk).exists()


def test_update_own_category_but_not_its_type(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    assert client.patch(f"{URL}{cat.pk}/", {"name": "Animals", "color": "#000000"}, format="json").status_code == 200
    res = client.patch(f"{URL}{cat.pk}/", {"type": "income"}, format="json")
    assert res.status_code == 400 and "type" in res.json()["error"]["details"]


def test_delete_unused_category(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    assert client.delete(f"{URL}{cat.pk}/").status_code == 204


def test_delete_category_in_use_is_blocked_with_clear_error(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_tx(user, cat)
    res = client.delete(f"{URL}{cat.pk}/")
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "category_in_use" and "reassign_to" in res.json()["error"]["message"]
    assert Transaction.objects.filter(category=cat).count() == 1  # nothing lost


def test_delete_with_reassign_moves_transactions(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_tx(user, cat)
    target = system("Others")
    assert client.delete(f"{URL}{cat.pk}/?reassign_to={target.pk}").status_code == 204
    assert Transaction.objects.get(user=user).category == target
    assert not Category.objects.filter(pk=cat.pk).exists()


@pytest.mark.parametrize("bad", ["abc", "999999", "self", "income", "other_users"])
def test_reassign_target_must_be_valid(client, user, other_user, bad):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_tx(user, cat)
    target = {"self": cat.pk, "income": system("Salary", "income").pk,
              "other_users": Category.objects.create(user=other_user, name="Z", type="expense").pk}.get(bad, bad)
    res = client.delete(f"{URL}{cat.pk}/?reassign_to={target}")
    assert res.status_code == 400
    assert Category.objects.filter(pk=cat.pk).exists() and Transaction.objects.filter(category=cat).exists()


# ---- a category used by recurring payments (regression: this used to be an unhandled 500) ----
def make_rule(user, category, description="Insurance"):
    from apps.recurring.models import RecurringTransaction
    return RecurringTransaction.objects.create(user=user, category=category, type="expense", amount="9.00", description=description,
                                               frequency="monthly", start_date=date(2027, 6, 1))


def test_conflict_reports_how_many_transactions_and_recurring_payments_use_it(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_tx(user, cat)
    make_tx(user, cat)
    make_rule(user, cat)
    err = client.delete(f"{URL}{cat.pk}/").json()["error"]
    assert err["code"] == "category_in_use" and "reassign_to" in err["message"]
    assert err["details"] == {"transactions": 2, "recurring": 1}


def test_a_category_used_only_by_a_recurring_payment_is_also_protected(client, user):
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_rule(user, cat)
    res = client.delete(f"{URL}{cat.pk}/")
    assert res.status_code == 409 and res.json()["error"]["details"] == {"transactions": 0, "recurring": 1}
    assert Category.objects.filter(pk=cat.pk).exists()


def test_reassign_moves_transactions_and_recurring_payments_then_deletes(client, user):
    from apps.recurring.models import RecurringTransaction
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    make_tx(user, cat)
    rule = make_rule(user, cat)
    target = system("Others")
    res = client.delete(f"{URL}{cat.pk}/?reassign_to={target.pk}")
    assert res.status_code == 204                                            # not a 500
    assert not Category.objects.filter(pk=cat.pk).exists()
    assert Transaction.objects.get(user=user).category == target
    assert RecurringTransaction.objects.get(pk=rule.pk).category == target


def test_reassign_works_when_only_a_recurring_payment_uses_the_category(client, user):
    from apps.recurring.models import RecurringTransaction
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    rule = make_rule(user, cat)
    assert client.delete(f"{URL}{cat.pk}/?reassign_to={system('Others').pk}").status_code == 204
    assert RecurringTransaction.objects.get(pk=rule.pk).category == system("Others")


def test_deleting_a_category_also_removes_its_budget(client, user):
    from apps.budgets.models import Budget
    cat = Category.objects.create(user=user, name="Pets", type="expense")
    Budget.objects.create(user=user, category=cat, month="2026-03-01", amount="50.00")
    assert client.delete(f"{URL}{cat.pk}/").status_code == 204
    assert not Budget.objects.filter(user=user).exists()


def test_errors_without_extra_facts_still_have_null_details(client):
    res = client.get(f"{URL}999999/")
    assert res.status_code == 404 and res.json()["error"]["details"] is None
