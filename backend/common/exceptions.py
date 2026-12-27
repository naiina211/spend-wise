"""One error envelope for the whole API: {"error": {"code", "message", "details"}}."""
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.views import exception_handler


def api_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is None:  # unhandled -> Django returns a 500; never leak internals
        return None

    if isinstance(exc, ValidationError):
        code, message, details = "validation_error", "Invalid input.", response.data
    else:
        detail = response.data.get("detail") if isinstance(response.data, dict) else None
        code = getattr(getattr(exc, "detail", None), "code", None) or _default_code(response.status_code)
        message = str(detail) if detail else "Request failed."
        details = getattr(exc, "extra", None)   # an exception may carry machine-readable facts (e.g. how many rows block a delete)

    response.data = {"error": {"code": code, "message": message, "details": details}}
    return response


def _default_code(http_status: int) -> str:
    return {
        status.HTTP_401_UNAUTHORIZED: "not_authenticated",
        status.HTTP_403_FORBIDDEN: "permission_denied",
        status.HTTP_404_NOT_FOUND: "not_found",
        status.HTTP_429_TOO_MANY_REQUESTS: "throttled",
    }.get(http_status, "error")
