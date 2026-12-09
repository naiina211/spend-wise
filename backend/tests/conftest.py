import pytest
from django.core.cache import cache
from rest_framework.test import APIClient


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def browser():
    """Behaves like a browser: CSRF is enforced and cookies persist."""
    return APIClient(enforce_csrf_checks=True)


@pytest.fixture
def make_user(db):
    from apps.accounts.models import User

    def _make(email="jane@example.com"):
        return User.objects.create_user(email, "S3cure-pass-123!")

    return _make


@pytest.fixture
def make_client():
    def _make(user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    return _make


@pytest.fixture
def user(make_user):
    return make_user("jane@example.com")


@pytest.fixture
def other_user(make_user):
    return make_user("bob@example.com")


@pytest.fixture
def client(make_client, user):
    return make_client(user)


@pytest.fixture
def other_client(make_client, other_user):
    return make_client(other_user)
