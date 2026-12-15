import pytest
from django.db import IntegrityError, transaction

from apps.notifications.models import Notification
from apps.notifications.services import notify

URL = "/api/v1/notifications/"
pytestmark = pytest.mark.django_db


def make(user, title="t", read=False, key=None, type="budget_warning"):
    return Notification.objects.create(user=user, type=type, title=title, message="m", is_read=read, dedupe_key=key)


def test_requires_authentication(api_client):
    assert api_client.get(URL).status_code == 401
    assert api_client.get(URL + "unread-count/").status_code == 401
    assert api_client.post(URL + "read-all/").status_code == 401


def test_list_is_own_only_newest_first_and_paginated(client, user, other_user):
    make(user, "old")
    make(user, "new")
    make(other_user, "theirs")
    data = client.get(URL).json()
    assert data["count"] == 2 and [r["title"] for r in data["results"]] == ["new", "old"]


def test_filter_by_read_state_and_type(client, user):
    make(user, "a", read=True)
    make(user, "b", type="monthly_summary")
    assert [r["title"] for r in client.get(URL, {"is_read": "false"}).json()["results"]] == ["b"]
    assert [r["title"] for r in client.get(URL, {"type": "budget_warning"}).json()["results"]] == ["a"]


def test_unread_count(client, user, other_user):
    make(user)
    make(user)
    make(user, read=True)
    make(other_user)
    assert client.get(URL + "unread-count/").json() == {"count": 2}


def test_mark_one_read_is_idempotent(client, user):
    n = make(user)
    assert client.post(f"{URL}{n.pk}/read/").json()["is_read"] is True
    assert client.post(f"{URL}{n.pk}/read/").status_code == 200
    n.refresh_from_db()
    assert n.is_read


def test_mark_all_read_only_touches_own(client, user, other_user):
    make(user)
    make(user)
    theirs = make(other_user)
    assert client.post(URL + "read-all/").json() == {"updated": 2}
    theirs.refresh_from_db()
    assert theirs.is_read is False
    assert client.get(URL + "unread-count/").json() == {"count": 0}


def test_cannot_see_or_modify_other_users_notifications(client, other_user):
    theirs = make(other_user)
    assert client.get(f"{URL}{theirs.pk}/").status_code == 404
    assert client.post(f"{URL}{theirs.pk}/read/").status_code == 404
    theirs.refresh_from_db()
    assert theirs.is_read is False


def test_users_cannot_create_edit_or_delete_notifications(client, user):
    n = make(user)
    assert client.post(URL, {"title": "x"}, format="json").status_code == 405
    assert client.patch(f"{URL}{n.pk}/", {"is_read": True}, format="json").status_code == 405
    assert client.delete(f"{URL}{n.pk}/").status_code == 405


def test_notify_is_idempotent_per_dedupe_key(user, other_user):
    assert notify(user, "budget_warning", "t", "m", dedupe_key="k1") is True
    assert notify(user, "budget_warning", "t", "m", dedupe_key="k1") is False
    assert notify(other_user, "budget_warning", "t", "m", dedupe_key="k1") is True  # keys are per user
    assert Notification.objects.count() == 2


def test_notify_without_key_always_creates(user):
    notify(user, "monthly_summary", "t", "m")
    notify(user, "monthly_summary", "t", "m")
    assert Notification.objects.count() == 2


def test_database_enforces_dedupe(user):
    make(user, key="k")
    with pytest.raises(IntegrityError), transaction.atomic():
        make(user, key="k")
