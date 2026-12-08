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
