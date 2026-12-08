import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User


@pytest.mark.django_db
def test_health_endpoint_reports_database(api_client):
    res = api_client.get("/api/v1/health/")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "database": "up"}


@pytest.mark.django_db
def test_unknown_route_returns_404():
    res = APIClient().get("/api/v1/does-not-exist/")
    assert res.status_code == 404


@pytest.mark.django_db
def test_create_user_normalizes_email_and_hashes_password():
    user = User.objects.create_user("Jane@Example.COM", "S3cure-pass-123")
    assert user.email == "jane@example.com"
    assert user.password != "S3cure-pass-123"
    assert user.check_password("S3cure-pass-123")


@pytest.mark.django_db
def test_email_is_unique():
    User.objects.create_user("a@example.com", "x")
    with pytest.raises(Exception):
        User.objects.create_user("a@example.com", "y")


def test_swagger_schema_generates(db):
    res = APIClient().get("/api/schema/")
    assert res.status_code == 200
