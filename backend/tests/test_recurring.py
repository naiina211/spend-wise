from datetime import date, datetime, timedelta, timezone as tz

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import IntegrityError, transaction
from io import StringIO

from apps.budgets.models import Budget
from apps.notifications.models import Notification
from apps.recurring import services
from apps.recurring.models import RecurringTransaction
from apps.recurring.schedule import nth_occurrence
from apps.transactions.models import Category, Transaction
from common.timeutils import user_today

pytestmark = pytest.mark.django_db
URL = "/api/v1/recurring/"


def cat(name, ctype="expense"):
    return Category.objects.get(user__isnull=True, name=name, type=ctype)


def rule(user, start=date(2026, 1, 15), frequency="monthly", category="Rent", amount="1350.00", ctype="expense", **kw):
    return RecurringTransaction.objects.create(
        user=user, category=cat(category, ctype), type=ctype, amount=amount, description=kw.pop("description", "Rent"),
        frequency=frequency, start_date=start, **kw)


def txs(r):
    return list(Transaction.objects.filter(recurring_source=r).order_by("date").values_list("date", flat=True))


def run(*args):
    out = StringIO()
    call_command(*args, stdout=out)
    return out.getvalue()


# ======================= schedule maths (pure) =======================
@pytest.mark.parametrize("start,freq,n,expected", [
    (date(2026, 3, 1), "daily", 3, date(2026, 3, 4)),
    (date(2026, 3, 1), "weekly", 2, date(2026, 3, 15)),
    (date(2026, 1, 31), "monthly", 1, date(2026, 2, 28)),      # clamped
    (date(2026, 1, 31), "monthly", 2, date(2026, 3, 31)),      # but not drifted: back to the 31st
    (date(2026, 1, 31), "monthly", 3, date(2026, 4, 30)),
    (date(2026, 11, 15), "monthly", 3, date(2027, 2, 15)),     # crosses the year
    (date(2024, 2, 29), "yearly", 1, date(2025, 2, 28)),       # leap day
    (date(2024, 2, 29), "yearly", 4, date(2028, 2, 29)),
    (date(2026, 6, 10), "yearly", 0, date(2026, 6, 10)),
])
def test_nth_occurrence(start, freq, n, expected):
    assert nth_occurrence(start, freq, n) == expected


def test_unknown_frequency_raises():
    with pytest.raises(ValueError):
        nth_occurrence(date(2026, 1, 1), "hourly", 1)


# ======================= generation engine =======================
def test_monthly_catch_up_creates_each_missed_occurrence(user):
    r = rule(user, start=date(2026, 1, 15))
    result = services.generate_due_transactions(as_of=date(2026, 4, 20))
    assert txs(r) == [date(2026, 1, 15), date(2026, 2, 15), date(2026, 3, 15), date(2026, 4, 15)]
    assert (result.rules_processed, result.transactions_created, result.errors) == (1, 4, 0)
    r.refresh_from_db()
    assert r.next_due_date == date(2026, 5, 15) and r.occurrences_generated == 4


def test_generated_transaction_copies_the_rule(user):
    r = rule(user, start=date(2026, 3, 3), payment_method="bank_transfer", notes="Landlord", description="March rent")
    services.generate_due_transactions(as_of=date(2026, 3, 3))
    t = Transaction.objects.get(recurring_source=r)
    assert (t.user, t.category, t.type, str(t.amount), t.description, t.payment_method, t.notes, t.date) == (
        user, cat("Rent"), "expense", "1350.00", "March rent", "bank_transfer", "Landlord", date(2026, 3, 3))


def test_running_twice_never_duplicates(user):
    r = rule(user)
    services.generate_due_transactions(as_of=date(2026, 3, 20))
    again = services.generate_due_transactions(as_of=date(2026, 3, 20))
    assert again.transactions_created == 0 and again.rules_processed == 0
    assert txs(r) == [date(2026, 1, 15), date(2026, 2, 15), date(2026, 3, 15)]
    for _ in range(3):
        services.generate_due_transactions(as_of=date(2026, 3, 20))
    assert Transaction.objects.filter(recurring_source=r).count() == 3


def test_database_itself_rejects_a_duplicate_occurrence(user):
    r = rule(user)
    services.generate_due_transactions(as_of=date(2026, 1, 15))
    with pytest.raises(IntegrityError), transaction.atomic():
        Transaction.objects.create(user=user, category=cat("Rent"), type="expense", amount="1.00",
                                   date=date(2026, 1, 15), description="dup", recurring_source=r)


def test_existing_occurrence_from_a_concurrent_run_is_not_duplicated_or_an_error(user):
    r = rule(user)
    # simulate another worker having already inserted the Jan 15 occurrence before we got the lock
    Transaction.objects.create(user=user, category=cat("Rent"), type="expense", amount="1350.00",
                               date=date(2026, 1, 15), description="Rent", recurring_source=r)
    result = services.generate_due_transactions(as_of=date(2026, 2, 20))
    assert txs(r) == [date(2026, 1, 15), date(2026, 2, 15)] and result.errors == 0
    r.refresh_from_db()
    assert r.next_due_date == date(2026, 3, 15)


def test_future_and_paused_rules_are_not_generated(user):
    future = rule(user, start=date(2026, 6, 1))
    paused = rule(user, start=date(2026, 1, 1), is_active=False, description="Paused")
    result = services.generate_due_transactions(as_of=date(2026, 3, 1))
    assert result.transactions_created == 0 and not Transaction.objects.filter(recurring_source__in=[future, paused]).exists()


def test_end_date_is_inclusive_and_completes_the_rule(user):
    r = rule(user, start=date(2026, 1, 15), end_date=date(2026, 3, 15))
    services.generate_due_transactions(as_of=date(2026, 12, 31))
    assert txs(r) == [date(2026, 1, 15), date(2026, 2, 15), date(2026, 3, 15)]
    r.refresh_from_db()
    assert r.is_active is False and r.status == "completed"
    assert services.generate_due_transactions(as_of=date(2027, 12, 31)).transactions_created == 0


@pytest.mark.parametrize("freq,as_of,expected", [
    ("daily", date(2026, 3, 4), 4), ("weekly", date(2026, 3, 15), 3), ("monthly", date(2026, 5, 1), 3), ("yearly", date(2028, 3, 1), 3)])
def test_every_frequency(user, freq, as_of, expected):
    r = rule(user, start=date(2026, 3, 1), frequency=freq)
    services.generate_due_transactions(as_of=as_of)
    assert Transaction.objects.filter(recurring_source=r).count() == expected


def test_month_end_rule_keeps_its_anchor_day(user):
    r = rule(user, start=date(2026, 1, 31))
    services.generate_due_transactions(as_of=date(2026, 4, 30))
    assert txs(r) == [date(2026, 1, 31), date(2026, 2, 28), date(2026, 3, 31), date(2026, 4, 30)]


def test_income_rules_work_too(user):
    r = rule(user, category="Salary", ctype="income", amount="4200.00", description="Salary", start=date(2026, 3, 1))
    services.generate_due_transactions(as_of=date(2026, 3, 1))
    assert Transaction.objects.get(recurring_source=r).type == "income"


def test_deleted_generated_transaction_is_not_resurrected(user):
    r = rule(user)
    services.generate_due_transactions(as_of=date(2026, 2, 20))
    Transaction.objects.filter(recurring_source=r, date=date(2026, 1, 15)).delete()
    services.generate_due_transactions(as_of=date(2026, 2, 20))
    assert txs(r) == [date(2026, 2, 15)]


def test_deleting_a_rule_keeps_the_history(user):
    r = rule(user)
    services.generate_due_transactions(as_of=date(2026, 2, 20))
    r.delete()
    assert Transaction.objects.filter(user=user).count() == 2
    assert Transaction.objects.filter(user=user, recurring_source__isnull=False).count() == 0


def test_each_user_gets_their_own_local_today(user, other_user):
    user.profile.timezone = "Pacific/Kiritimati"           # UTC+14: already March 11th at 12:00 UTC on March 10th
    user.profile.save()
    mine = rule(user, start=date(2026, 3, 11))
    theirs = rule(other_user, start=date(2026, 3, 11))     # UTC user: still March 10th
    services.generate_due_transactions(now=datetime(2026, 3, 10, 12, 0, tzinfo=tz.utc))
    assert txs(mine) == [date(2026, 3, 11)] and txs(theirs) == []


def test_one_failing_rule_does_not_stop_the_others(user, other_user, monkeypatch):
    bad, good = rule(user, description="bad"), rule(other_user, description="good")
    original = services._generate

    def flaky(r, today):
        if r.pk == bad.pk:
            Transaction.objects.create(user=r.user, category=r.category, type=r.type, amount=r.amount,
                                       date=r.next_due_date, description="partial", recurring_source=r)
            raise RuntimeError("boom")
        return original(r, today)

    monkeypatch.setattr(services, "_generate", flaky)
    result = services.generate_due_transactions(as_of=date(2026, 2, 20))
    assert result.errors == 1 and result.rules_processed == 1
    assert txs(good) == [date(2026, 1, 15), date(2026, 2, 15)]
    assert txs(bad) == []                                   # the failed rule rolled back completely, nothing half-done
    bad.refresh_from_db()
    assert bad.next_due_date == date(2026, 1, 15)           # ...so the next run retries it
    with pytest.raises(CommandError, match="1 rule"):
        run("generate_recurring", "--as-of", "2026-02-20")


def test_a_second_user_is_never_touched_by_the_first(user, other_user):
    mine, theirs = rule(user), rule(other_user)
    services.generate_due_transactions(as_of=date(2026, 1, 20))
    assert Transaction.objects.get(recurring_source=mine).user == user
    assert Transaction.objects.get(recurring_source=theirs).user == other_user


# ======================= notifications + budgets =======================
def test_generation_sends_one_notification_per_run(user):
    r = rule(user, start=date(2026, 3, 3), description="Rent")
    services.generate_due_transactions(as_of=date(2026, 3, 3))
    n = Notification.objects.get(user=user, type="recurring_generated")
    assert n.message == "Rent (USD 1,350.00, expense) was added for 03 Mar 2026." and n.metadata["recurring_id"] == r.id
    services.generate_due_transactions(as_of=date(2026, 3, 3))
    assert Notification.objects.filter(user=user, type="recurring_generated").count() == 1


def test_catch_up_sends_a_single_summary_notification(user):
    rule(user, start=date(2026, 1, 15), description="Gym")
    services.generate_due_transactions(as_of=date(2026, 3, 20))
    n = Notification.objects.get(user=user, type="recurring_generated")
    assert n.message.startswith("3 transactions for Gym") and n.metadata["count"] == 3


def test_nothing_due_means_no_notification(user):
    rule(user, start=date(2026, 6, 1))
    services.generate_due_transactions(as_of=date(2026, 3, 1))
    assert not Notification.objects.filter(user=user).exists()


def test_generated_expenses_trigger_budget_alerts(user):
    Budget.objects.create(user=user, category=cat("Rent"), month="2026-03-01", amount="1500.00")
    rule(user, start=date(2026, 3, 3))                      # 1350 of 1500 = 90%
    services.generate_due_transactions(as_of=date(2026, 3, 10))
    types = set(Notification.objects.filter(user=user).values_list("type", flat=True))
    assert types == {"recurring_generated", "budget_warning"}


# ======================= management command =======================
def test_command_reports_and_is_idempotent(user):
    rule(user)
    assert "created 2 transaction(s)" in run("generate_recurring", "--as-of", "2026-02-20")
    assert "created 0 transaction(s)" in run("generate_recurring", "--as-of", "2026-02-20")


def test_command_validates_date():
    with pytest.raises(CommandError):
        run("generate_recurring", "--as-of", "tomorrow")


def test_command_without_arguments_uses_todays_date(user):
    today = user_today(user)
    r = rule(user, start=today)
    run("generate_recurring")
    assert txs(r) == [today]


# ======================= API =======================
def today_of(user):
    return user_today(user)


def payload(user, **over):
    data = {"type": "expense", "category": cat("Rent").pk, "amount": "1350.00", "description": "Rent",
            "frequency": "monthly", "start_date": (today_of(user) + timedelta(days=30)).isoformat()}
    data.update(over)
    return data


def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401
    assert api_client.post(URL, {}, format="json").status_code == 401


def test_create_future_rule_does_not_generate_yet(client, user):
    res = client.post(URL, payload(user), format="json")
    assert res.status_code == 201
    body = res.json()
    assert body["status"] == "active" and body["occurrences_generated"] == 0 and body["next_due_date"] == body["start_date"]
    assert body["category_detail"]["name"] == "Rent" and Transaction.objects.count() == 0


def test_create_rule_starting_today_generates_immediately(client, user):
    res = client.post(URL, payload(user, start_date=today_of(user).isoformat()), format="json")
    assert res.status_code == 201
    t = Transaction.objects.get()
    assert t.date == today_of(user) and t.recurring_source_id == res.json()["id"]
    assert res.json()["occurrences_generated"] == 0   # the POST response predates generation...
    assert client.get(f"{URL}{res.json()['id']}/").json()["occurrences_generated"] == 1


def test_create_rule_in_the_past_catches_up(client, user):
    start = today_of(user) - timedelta(days=14)
    client.post(URL, payload(user, frequency="weekly", start_date=start.isoformat()), format="json")
    assert Transaction.objects.count() == 3                       # -14, -7, today


def test_generated_transactions_are_flagged_in_the_transactions_api(client, user):
    rid = client.post(URL, payload(user, start_date=today_of(user).isoformat()), format="json").json()["id"]
    row = client.get("/api/v1/transactions/").json()["results"][0]
    assert row["recurring_source"] == rid


def test_clients_cannot_forge_the_recurring_source(client, user):
    other = rule(user)
    res = client.post("/api/v1/transactions/", {"type": "expense", "category": cat("Food").pk, "amount": "5.00",
                                                "description": "x", "date": "2026-03-01", "recurring_source": other.pk}, format="json")
    assert res.status_code == 201 and Transaction.objects.get(pk=res.json()["id"]).recurring_source is None


@pytest.mark.parametrize("field,value", [
    ("amount", "0"), ("amount", "-5"), ("frequency", "hourly"), ("description", "  "), ("type", "gift"),
    ("start_date", "nope"), ("payment_method", "bitcoin")])
def test_field_validation(client, user, field, value):
    assert client.post(URL, payload(user, **{field: value}), format="json").status_code == 400


def test_type_must_match_category(client, user):
    res = client.post(URL, payload(user, type="income"), format="json")      # Rent is an expense category
    assert res.status_code == 400 and "category" in res.json()["error"]["details"]


def test_cannot_use_another_users_category(client, other_user, user):
    theirs = Category.objects.create(user=other_user, name="Secret", type="expense")
    res = client.post(URL, payload(user, category=theirs.pk), format="json")
    assert res.status_code == 400 and res.json()["error"]["details"]["category"] == ["Invalid category."]


def test_start_date_window(client, user):
    today = today_of(user)
    assert client.post(URL, payload(user, start_date=(today - timedelta(days=400)).isoformat()), format="json").status_code == 400
    assert client.post(URL, payload(user, start_date=(today + timedelta(days=4000)).isoformat()), format="json").status_code == 400


def test_end_date_cannot_precede_start(client, user):
    start = today_of(user) + timedelta(days=10)
    res = client.post(URL, payload(user, start_date=start.isoformat(), end_date=(start - timedelta(days=1)).isoformat()), format="json")
    assert res.status_code == 400 and "end_date" in res.json()["error"]["details"]


def test_schedule_identity_cannot_be_changed_but_details_can(client, user):
    r = rule(user, start=date(2026, 6, 1))
    assert client.patch(f"{URL}{r.pk}/", {"frequency": "weekly"}, format="json").status_code == 400
    assert client.patch(f"{URL}{r.pk}/", {"start_date": "2026-07-01"}, format="json").status_code == 400
    assert client.patch(f"{URL}{r.pk}/", {"type": "income"}, format="json").status_code == 400
    ok = client.patch(f"{URL}{r.pk}/", {"amount": "1400.00", "description": "New rent", "category": cat("Bills").pk}, format="json")
    assert ok.status_code == 200 and ok.json()["amount"] == "1400.00"


def test_clients_cannot_set_progress_fields(client, user):
    r = rule(user, start=date(2026, 6, 1))
    client.patch(f"{URL}{r.pk}/", {"next_due_date": "2030-01-01", "occurrences_generated": 99, "is_active": False}, format="json")
    r.refresh_from_db()
    assert (r.next_due_date, r.occurrences_generated, r.is_active) == (date(2026, 6, 1), 0, True)


def test_isolation(client, other_user):
    theirs = rule(other_user)
    assert client.get(URL).json()["count"] == 0
    for call in (lambda: client.get(f"{URL}{theirs.pk}/"), lambda: client.patch(f"{URL}{theirs.pk}/", {"amount": "1"}, format="json"),
                 lambda: client.delete(f"{URL}{theirs.pk}/"), lambda: client.post(f"{URL}{theirs.pk}/pause/"),
                 lambda: client.post(f"{URL}{theirs.pk}/resume/")):
        assert call().status_code == 404
    assert RecurringTransaction.objects.filter(pk=theirs.pk, is_active=True).exists()


def test_list_filters_and_search(client, user):
    rule(user, description="Netflix", frequency="monthly", category="Entertainment", start=date(2026, 6, 1))
    rule(user, description="Gym", frequency="weekly", category="Healthcare", start=date(2026, 6, 1), is_active=False)
    rule(user, description="Salary", frequency="monthly", category="Salary", ctype="income", start=date(2026, 6, 1))
    names = lambda **p: sorted(r["description"] for r in client.get(URL, p).json()["results"])
    assert names(is_active="false") == ["Gym"] and names(frequency="monthly") == ["Netflix", "Salary"]
    assert names(type="income") == ["Salary"] and names(search="net") == ["Netflix"]


def test_pause_stops_generation_and_is_idempotent(client, user):
    r = rule(user)
    assert client.post(f"{URL}{r.pk}/pause/").json()["status"] == "paused"
    assert client.post(f"{URL}{r.pk}/pause/").status_code == 200
    services.generate_due_transactions(as_of=date(2026, 6, 1))
    assert txs(r) == []


def test_resume_skips_what_was_missed_while_paused(client, user):
    today = today_of(user)
    r = rule(user, start=today - timedelta(days=21), frequency="weekly", is_active=False)
    res = client.post(f"{URL}{r.pk}/resume/")
    assert res.status_code == 200 and res.json()["status"] == "active"
    assert res.json()["next_due_date"] == today.isoformat() or date.fromisoformat(res.json()["next_due_date"]) > today
    assert txs(r) == [today]                                  # today's occurrence is created, the 3 missed ones are not


def test_resume_is_a_noop_when_already_active(client, user):
    r = rule(user, start=date(2026, 6, 1))
    assert client.post(f"{URL}{r.pk}/resume/").json()["status"] == "active"


def test_cannot_resume_a_finished_rule(client, user):
    r = rule(user, start=date(2026, 1, 15), end_date=date(2026, 2, 15))
    services.generate_due_transactions(as_of=date(2026, 12, 31))
    res = client.post(f"{URL}{r.pk}/resume/")
    assert res.status_code == 409 and res.json()["error"]["code"] == "recurring_ended"


def test_shortening_end_date_completes_the_rule(client, user):
    r = rule(user, start=date(2026, 1, 15))
    services.generate_due_transactions(as_of=date(2026, 3, 20))      # next due 2026-04-15
    res = client.patch(f"{URL}{r.pk}/", {"end_date": "2026-03-31"}, format="json")
    assert res.status_code == 200 and res.json()["status"] == "completed"


def test_delete_rule_via_api_keeps_generated_transactions(client, user):
    r = rule(user)
    services.generate_due_transactions(as_of=date(2026, 2, 20))
    assert client.delete(f"{URL}{r.pk}/").status_code == 204
    assert Transaction.objects.filter(user=user).count() == 2


def test_list_query_count_is_constant(client, user, django_assert_max_num_queries):
    for i in range(15):
        rule(user, description=f"r{i}", start=date(2026, 6, 1))
    with django_assert_max_num_queries(4):
        assert client.get(URL).status_code == 200
