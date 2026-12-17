from datetime import date, timedelta
from decimal import Decimal

import pytest
from django.utils import timezone

from apps.notifications.models import Notification
from apps.savings_goals import services
from apps.savings_goals.models import SavingsContribution, SavingsGoal
from common.timeutils import user_today

URL = "/api/v1/goals/"
pytestmark = pytest.mark.django_db
D = Decimal


# ======================= pure maths =======================
def metrics(target="1000", saved="0", target_date=None, start=date(2026, 3, 1), today=date(2026, 3, 1)):
    return services.goal_metrics(D(target), D(saved), target_date, start, today)


def test_goal_without_a_date_has_no_pace_numbers():
    m = metrics()
    assert (m["status"], m["percent_complete"], m["days_left"], m["required_monthly"], m["on_track"]) == ("active", 0.0, None, None, None)


@pytest.mark.parametrize("saved,status,percent,remaining", [
    ("1000", "completed", 100.0, "0"), ("1500", "completed", 100.0, "0"),     # over-saving is still completed, percent capped
    ("999.99", "active", 99.9, "0.01"),                                       # rounded DOWN: never shows 100% unless truly done
    ("250", "active", 25.0, "750"), ("333.33", "active", 33.3, "666.67")])
def test_status_and_percent(saved, status, percent, remaining):
    m = metrics(saved=saved)
    assert (m["status"], m["percent_complete"], m["remaining"]) == (status, percent, D(remaining))


def test_overdue_goal_has_no_required_monthly_or_pace():
    m = metrics(saved="500", target_date=date(2026, 2, 28))
    assert m["status"] == "overdue" and m["days_left"] == -1 and m["required_monthly"] is None and m["on_track"] is None


def test_completed_beats_overdue():
    assert metrics(saved="1000", target_date=date(2026, 2, 28))["status"] == "completed"


def test_required_monthly_is_at_least_one_months_worth_when_the_deadline_is_close():
    m = metrics(target="1000", target_date=date(2026, 3, 11))                       # 10 days left: all of it is "this month"
    assert m["required_monthly"] == D("1000.00")


def test_required_monthly_spreads_the_remainder_over_the_months_left():
    m = metrics(target="1000", target_date=date(2026, 3, 1) + timedelta(days=365))  # 365 / 30.4375 = 11.99 months
    assert m["required_monthly"] == D("83.39")


def test_required_monthly_uses_what_is_left():
    m = metrics(target="1000", saved="300", target_date=date(2026, 3, 11))          # 10 days left, 700 to go
    assert m["required_monthly"] == D("700.00")


@pytest.mark.parametrize("saved,on_track", [("500", True), ("500.01", True), ("499.99", False)])
def test_on_track_follows_the_straight_line_schedule(saved, on_track):
    # 10-day goal, halfway (day 5): the schedule says 500 of 1000 should be saved
    m = metrics(saved=saved, start=date(2026, 3, 1), today=date(2026, 3, 6), target_date=date(2026, 3, 11))
    assert m["on_track"] is on_track


def test_goal_due_today_and_unfunded_is_not_on_track():
    assert metrics(saved="10", start=date(2026, 3, 1), today=date(2026, 3, 1), target_date=date(2026, 3, 1))["on_track"] is False


# ======================= helpers =======================
def today_of(user):
    return user_today(user)


def new_goal(client, user, **over):
    data = {"name": "Vacation", "target_amount": "2000.00", "target_date": (today_of(user) + timedelta(days=60)).isoformat()}
    data.update(over)
    return client.post(URL, data, format="json")


def make(user, name="Vacation", target="1000.00", days=60, **kw):
    date_ = None if days is None else today_of(user) + timedelta(days=days)
    return SavingsGoal.objects.create(user=user, name=name, target_amount=target, target_date=date_, **kw)


def contribute(client, goal_id, amount="100.00", **kw):
    return client.post(f"{URL}{goal_id}/contributions/", {"amount": amount, **kw}, format="json")


# ======================= goals CRUD =======================
def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401
    assert api_client.get(URL + "summary/").status_code == 401
    assert api_client.post(URL + "1/contributions/", {}, format="json").status_code == 401


def test_create_goal(client, user):
    res = new_goal(client, user)
    assert res.status_code == 201
    body = res.json()
    assert (body["name"], body["target_amount"], body["saved_amount"], body["remaining_amount"]) == ("Vacation", "2000.00", "0.00", "2000.00")
    assert (body["status"], body["percent_complete"], body["days_left"], body["on_track"]) == ("active", 0.0, 60, True)
    assert SavingsGoal.objects.get().user == user


def test_goal_without_target_date(client, user):
    res = new_goal(client, user, target_date=None)
    assert res.status_code == 201 and res.json()["days_left"] is None and res.json()["required_monthly"] is None


@pytest.mark.parametrize("over", [{"name": " "}, {"name": ""}, {"target_amount": "0"}, {"target_amount": "-5"}, {"target_amount": "abc"},
                                  {"target_date": "not-a-date"}, {"name": "x" * 101}])
def test_goal_validation(client, user, over):
    assert new_goal(client, user, **over).status_code == 400


def test_target_date_must_be_today_or_later_and_not_absurdly_far(client, user):
    today = today_of(user)
    assert new_goal(client, user, target_date=(today - timedelta(days=1)).isoformat()).status_code == 400
    assert new_goal(client, user, name="Today", target_date=today.isoformat()).status_code == 201
    assert new_goal(client, user, name="Far", target_date=(today + timedelta(days=366 * 60)).isoformat()).status_code == 400


def test_goal_names_are_unique_per_user_case_insensitively(client, other_client, user, other_user):
    assert new_goal(client, user).status_code == 201
    assert new_goal(client, user, name="vacation").status_code == 400
    assert new_goal(other_client, other_user).status_code == 201        # another user may reuse the name


def test_update_goal(client, user):
    g = make(user)
    res = client.patch(f"{URL}{g.pk}/", {"name": "Holiday", "target_amount": "1500.00"}, format="json")
    assert res.status_code == 200 and res.json()["name"] == "Holiday" and res.json()["target_amount"] == "1500.00"
    assert client.patch(f"{URL}{g.pk}/", {"name": "HOLIDAY"}, format="json").status_code == 200      # its own name is not a clash


def test_unchanged_past_target_date_does_not_block_other_edits(client, user):
    g = make(user, days=-5)                                              # went overdue
    assert client.patch(f"{URL}{g.pk}/", {"name": "Still saving"}, format="json").status_code == 200
    assert client.patch(f"{URL}{g.pk}/", {"target_date": (today_of(user) - timedelta(days=1)).isoformat()}, format="json").status_code == 400
    assert client.patch(f"{URL}{g.pk}/", {"target_date": (today_of(user) + timedelta(days=30)).isoformat()}, format="json").status_code == 200


def test_clients_cannot_fake_progress(client, user):
    g = make(user)
    client.patch(f"{URL}{g.pk}/", {"saved_amount": "999.00", "status": "completed", "percent_complete": 100, "saved": "999"}, format="json")
    assert client.get(f"{URL}{g.pk}/").json()["saved_amount"] == "0.00"


def test_delete_goal_removes_its_contributions(client, user):
    g = make(user)
    contribute(client, g.pk)
    assert client.delete(f"{URL}{g.pk}/").status_code == 204
    assert not SavingsContribution.objects.exists()


def test_list_is_own_only_and_soonest_deadline_first(client, user, other_user):
    make(user, "Later", days=200)
    make(user, "Sooner", days=20)
    make(user, "No date", days=None)
    make(other_user, "Theirs")
    assert [g["name"] for g in client.get(URL).json()["results"]] == ["Sooner", "Later", "No date"]


def test_list_query_count_is_constant(client, user, django_assert_max_num_queries):
    for i in range(12):
        g = make(user, f"Goal {i}")
        SavingsContribution.objects.bulk_create([SavingsContribution(goal=g, amount="10.00", date=today_of(user)) for _ in range(3)])
    with django_assert_max_num_queries(4):
        res = client.get(URL)
    assert res.status_code == 200 and res.json()["results"][0]["saved_amount"] == "30.00"


# ======================= contributions =======================
def test_contribution_updates_progress(client, user):
    g = make(user, target="1000.00")
    res = contribute(client, g.pk, "250.00", note="Bonus")
    assert res.status_code == 201
    body = res.json()
    assert body["contribution"]["amount"] == "250.00" and body["contribution"]["note"] == "Bonus"
    assert (body["goal"]["saved_amount"], body["goal"]["remaining_amount"], body["goal"]["percent_complete"]) == ("250.00", "750.00", 25.0)
    contribute(client, g.pk, "100.50")
    assert client.get(f"{URL}{g.pk}/").json()["saved_amount"] == "350.50"


def test_contribution_date_defaults_to_today_and_can_be_in_the_past(client, user):
    g = make(user)
    assert contribute(client, g.pk).json()["contribution"]["date"] == today_of(user).isoformat()
    past = (today_of(user) - timedelta(days=400)).isoformat()
    assert contribute(client, g.pk, date=past).status_code == 201       # logging old savings is fine


@pytest.mark.parametrize("over", [{"amount": "0"}, {"amount": "-10"}, {"amount": "abc"}, {"amount": "0.001"}, {"date": "nope"}])
def test_contribution_validation(client, user, over):
    g = make(user)
    assert client.post(f"{URL}{g.pk}/contributions/", {"amount": "10.00", **over}, format="json").status_code == 400


def test_future_dated_contribution_rejected(client, user):
    g = make(user)
    res = contribute(client, g.pk, date=(today_of(user) + timedelta(days=1)).isoformat())
    assert res.status_code == 400 and "date" in res.json()["error"]["details"]


def test_decimal_precision_is_exact(client, user):
    g = make(user)
    contribute(client, g.pk, "0.10")
    contribute(client, g.pk, "0.20")
    assert client.get(f"{URL}{g.pk}/").json()["saved_amount"] == "0.30"


def test_percent_never_shows_100_until_actually_complete(client, user):
    g = make(user, target="1000.00")
    body = contribute(client, g.pk, "999.99").json()["goal"]
    assert (body["percent_complete"], body["status"]) == (99.9, "active")
    assert contribute(client, g.pk, "0.01").json()["goal"]["status"] == "completed"


def test_over_saving_is_allowed_and_reported_honestly(client, user):
    g = make(user, target="100.00")
    body = contribute(client, g.pk, "150.00").json()["goal"]
    assert (body["saved_amount"], body["remaining_amount"], body["percent_complete"], body["status"]) == ("150.00", "0.00", 100.0, "completed")


def test_list_contributions_newest_first_and_paginated(client, user):
    g = make(user)
    today = today_of(user)
    for i, d in enumerate([today - timedelta(days=5), today, today - timedelta(days=2)]):
        contribute(client, g.pk, f"{i + 1}.00", date=d.isoformat())
    res = client.get(f"{URL}{g.pk}/contributions/").json()
    assert res["count"] == 3 and [r["amount"] for r in res["results"]] == ["2.00", "3.00", "1.00"]


def test_delete_contribution_reverses_progress(client, user):
    g = make(user, target="100.00")
    cid = contribute(client, g.pk, "100.00").json()["contribution"]["id"]
    assert client.get(f"{URL}{g.pk}/").json()["status"] == "completed"
    res = client.delete(f"{URL}{g.pk}/contributions/{cid}/")
    assert res.status_code == 200 and res.json()["saved_amount"] == "0.00" and res.json()["status"] == "active"


# ======================= isolation =======================
def test_other_users_goals_are_invisible_and_untouchable(client, other_user):
    theirs = make(other_user)
    c = SavingsContribution.objects.create(goal=theirs, amount="50.00", date=date(2026, 1, 1))
    calls = [lambda: client.get(f"{URL}{theirs.pk}/"), lambda: client.patch(f"{URL}{theirs.pk}/", {"name": "x"}, format="json"),
             lambda: client.delete(f"{URL}{theirs.pk}/"), lambda: client.get(f"{URL}{theirs.pk}/contributions/"),
             lambda: contribute(client, theirs.pk), lambda: client.delete(f"{URL}{theirs.pk}/contributions/{c.pk}/")]
    assert [call().status_code for call in calls] == [404] * 6
    assert SavingsGoal.objects.filter(pk=theirs.pk).exists() and theirs.contributions.count() == 1


def test_cannot_delete_a_contribution_through_the_wrong_goal(client, user):
    a, b = make(user, "A"), make(user, "B")
    cid = contribute(client, b.pk).json()["contribution"]["id"]
    assert client.delete(f"{URL}{a.pk}/contributions/{cid}/").status_code == 404
    assert SavingsContribution.objects.filter(pk=cid).exists()


# ======================= status, filters, pace via the API =======================
def test_overdue_status_and_filters(client, user):
    done, late, soon = make(user, "Done", target="100.00"), make(user, "Late", days=-3), make(user, "Soon", days=10)
    SavingsContribution.objects.create(goal=done, amount="100.00", date=today_of(user))
    names = lambda s: sorted(g["name"] for g in client.get(URL, {"status": s}).json()["results"])
    assert names("completed") == ["Done"] and names("overdue") == ["Late"] and names("active") == ["Soon"]
    assert client.get(URL, {"status": "bogus"}).status_code == 400
    assert client.get(f"{URL}{late.pk}/").json()["status"] == "overdue"


def test_no_date_goals_count_as_active_in_filter(client, user):
    make(user, "Open ended", days=None)
    assert [g["name"] for g in client.get(URL, {"status": "active"}).json()["results"]] == ["Open ended"]


def test_on_track_and_required_monthly_over_time(client, user):
    g = make(user, target="1000.00", days=30)
    SavingsGoal.objects.filter(pk=g.pk).update(created_at=timezone.now() - timedelta(days=30))   # created 30 days ago; 60-day goal
    assert client.get(f"{URL}{g.pk}/").json()["on_track"] is False                                # 0 of an expected 500
    body = contribute(client, g.pk, "500.00").json()["goal"]
    assert body["on_track"] is True and body["required_monthly"] == "500.00"


def test_summary(client, user, other_user):
    done = make(user, "Done", target="100.00")
    SavingsContribution.objects.create(goal=done, amount="100.00", date=today_of(user))
    make(user, "Late", target="500.00", days=-1)
    g = make(user, "Active", target="1000.00")
    SavingsContribution.objects.create(goal=g, amount="250.00", date=today_of(user))
    make(other_user, "Theirs", target="99999.00")
    assert client.get(URL + "summary/").json() == {"total_goals": 3, "active": 1, "completed": 1, "overdue": 1,
                                                    "total_target": "1600.00", "total_saved": "350.00"}


def test_summary_with_no_goals(client):
    assert client.get(URL + "summary/").json()["total_goals"] == 0


# ======================= completion notification =======================
def goal_notes(user):
    return list(Notification.objects.filter(user=user, type="goal_completed"))


def test_completion_sends_exactly_one_notification(client, user):
    g = make(user, "Laptop", target="100.00")
    contribute(client, g.pk, "60.00")
    assert goal_notes(user) == []
    contribute(client, g.pk, "40.00")
    n, = goal_notes(user)
    assert n.title == "Goal reached: Laptop" and "USD 100.00" in n.message and n.metadata["goal_id"] == g.pk
    contribute(client, g.pk, "10.00")
    assert len(goal_notes(user)) == 1


def test_undoing_and_redoing_does_not_notify_twice(client, user):
    g = make(user, target="100.00")
    cid = contribute(client, g.pk, "100.00").json()["contribution"]["id"]
    client.delete(f"{URL}{g.pk}/contributions/{cid}/")
    contribute(client, g.pk, "100.00")
    assert len(goal_notes(user)) == 1


def test_lowering_the_target_can_complete_a_goal(client, user):
    g = make(user, target="1000.00")
    contribute(client, g.pk, "300.00")
    assert goal_notes(user) == []
    client.patch(f"{URL}{g.pk}/", {"target_amount": "300.00"}, format="json")
    assert len(goal_notes(user)) == 1 and client.get(f"{URL}{g.pk}/").json()["status"] == "completed"


def test_completion_notification_failure_does_not_break_the_contribution(client, user, monkeypatch):
    g = make(user, target="100.00")
    monkeypatch.setattr("apps.savings_goals.services.notify", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    assert contribute(client, g.pk, "100.00").status_code == 201
    assert SavingsContribution.objects.count() == 1
