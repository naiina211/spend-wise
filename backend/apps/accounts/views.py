from django.contrib.auth import authenticate
from django.contrib.auth.models import update_last_login
from django.middleware.csrf import get_token
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import generics, serializers, status
from rest_framework.exceptions import AuthenticationFailed, NotAuthenticated
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
from rest_framework_simplejwt.tokens import RefreshToken

from common.csrf import enforce_csrf

from .cookies import clear_refresh_cookie, set_refresh_cookie
from .serializers import ChangePasswordSerializer, LoginSerializer, RegisterSerializer, UserSerializer

AccessResponse = inline_serializer("AccessToken", {"access": serializers.CharField()})
SessionResponse = inline_serializer("Session", {"access": serializers.CharField(), "user": UserSerializer()})


class PublicAuthView(APIView):
    """Unauthenticated, rate-limited endpoint (scope set per view)."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]

    def get_authenticate_header(self, request):
        # Without this DRF turns "not authenticated" into 403 on views that have no auth classes.
        return "Bearer"


def _session_response(request, user, http_status=status.HTTP_200_OK):
    """Issue tokens: access in the body (kept in JS memory), refresh in an HttpOnly cookie."""
    refresh = RefreshToken.for_user(user)
    response = Response({"access": str(refresh.access_token), "user": UserSerializer(user).data}, status=http_status)
    set_refresh_cookie(response, str(refresh))
    get_token(request)  # makes Django set the csrftoken cookie for later cookie-authenticated calls
    return response


class RegisterView(PublicAuthView):
    throttle_scope = "auth_register"

    @extend_schema(request=RegisterSerializer, responses={201: SessionResponse})
    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return _session_response(request, user, status.HTTP_201_CREATED)


class LoginView(PublicAuthView):
    throttle_scope = "auth_login"

    @extend_schema(request=LoginSerializer, responses={200: SessionResponse})
    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(request, username=serializer.validated_data["email"].strip().lower(),
                            password=serializer.validated_data["password"])
        if user is None:
            # Same message for unknown email and wrong password: no account enumeration.
            raise AuthenticationFailed("Invalid email or password.", code="invalid_credentials")
        update_last_login(None, user)
        return _session_response(request, user)


class RefreshView(PublicAuthView):
    """Cookie-authenticated, so CSRF is enforced. Rotates the refresh token (old one is blacklisted)."""

    throttle_scope = "auth_refresh"

    @extend_schema(request=None, responses={200: AccessResponse})
    def post(self, request):
        enforce_csrf(request)
        raw = request.COOKIES.get("refresh_token")
        if not raw:
            raise NotAuthenticated("No active session.")
        serializer = TokenRefreshSerializer(data={"refresh": raw})
        try:
            serializer.is_valid(raise_exception=True)
        except (TokenError, AuthenticationFailed, serializers.ValidationError):
            response = Response(
                {"error": {"code": "invalid_token", "message": "Session expired. Please log in again.", "details": None}},
                status=status.HTTP_401_UNAUTHORIZED,
            )
            clear_refresh_cookie(response)
            return response
        data = serializer.validated_data
        response = Response({"access": data["access"]})
        set_refresh_cookie(response, data["refresh"])
        return response


class LogoutView(PublicAuthView):
    """Blacklists the refresh token and clears the cookie. Always succeeds (idempotent)."""

    throttle_scope = "auth_refresh"

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        enforce_csrf(request)
        raw = request.COOKIES.get("refresh_token")
        if raw:
            try:
                RefreshToken(raw).blacklist()
            except TokenError:
                pass  # already invalid or blacklisted
        response = Response(status=status.HTTP_204_NO_CONTENT)
        clear_refresh_cookie(response)
        return response


class CsrfView(PublicAuthView):
    """Sets the csrftoken cookie. The SPA calls this before refresh when no CSRF cookie exists."""

    throttle_classes = []

    @extend_schema(responses={204: None})
    def get(self, request):
        get_token(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(generics.RetrieveUpdateAPIView):
    """The current user's account + profile. Only ever returns request.user, so there is no ID to tamper with."""

    serializer_class = UserSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_object(self):
        return self.request.user


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_password"

    @extend_schema(request=ChangePasswordSerializer, responses={200: SessionResponse})
    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        user = request.user
        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=["password"])
        # Sign out every other device, then keep *this* one signed in with fresh tokens.
        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)
        return _session_response(request, user)
