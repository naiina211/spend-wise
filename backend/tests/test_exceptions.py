from rest_framework.exceptions import NotAuthenticated, ValidationError

from common.exceptions import api_exception_handler


def test_validation_error_envelope():
    res = api_exception_handler(ValidationError({"amount": ["Required."]}), {})
    assert res.data["error"]["code"] == "validation_error"
    assert res.data["error"]["details"] == {"amount": ["Required."]}


def test_auth_error_envelope():
    res = api_exception_handler(NotAuthenticated(), {})
    assert res.status_code == 401
    assert set(res.data["error"]) == {"code", "message", "details"}
