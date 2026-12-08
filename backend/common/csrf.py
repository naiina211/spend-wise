"""CSRF enforcement for cookie-authenticated endpoints that are not behind SessionAuthentication.

Bearer-token endpoints don't need this: browsers never attach an Authorization header automatically.
The refresh/logout endpoints rely on the refresh *cookie*, which browsers DO attach automatically,
so they must verify Django's double-submit CSRF token (cookie value == X-CSRFToken header).
"""
from rest_framework.authentication import CSRFCheck
from rest_framework.exceptions import PermissionDenied


def enforce_csrf(request):
    check = CSRFCheck(lambda r: None)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise PermissionDenied(f"CSRF check failed: {reason}")
