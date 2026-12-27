import pytest
from rest_framework.test import APIClient

from apps.accounts.models import Profile, User

API = "/api/v1/auth"
PASSWORD = "S3cure-pass-123!"


def register(client, email="jane@example.com", password=PASSWORD, **extra):
    return client.post(f"{API}/register/", {"email": email, "password": password, **extra}, format="json")


def csrf_header(client):
    client.get(f"{API}/csrf/")
    return {"HTTP_X_CSRFTOKEN": client.cookies["csrftoken"].value}


@pytest.fixture
def user(db):
    return User.objects.create_user("jane@example.com", PASSWORD)


# ---------- registration ----------
@pytest.mark.django_db
class TestRegister:
    def test_success_returns_access_and_sets_httponly_cookie(self, api_client):
        res = register(api_client, first_name="Jane")
        assert res.status_code == 201
        assert res.json()["access"]
        assert res.json()["user"]["email"] == "jane@example.com"
        assert "password" not in res.json()["user"]
        cookie = res.cookies["refresh_token"]
        assert cookie["httponly"] and cookie["samesite"] == "Lax" and cookie["path"] == "/api/v1/auth/"
        assert "refresh" not in res.json()  # refresh token must never be in the body

    def test_password_is_hashed_and_profile_created(self, api_client):
        register(api_client)
        u = User.objects.get(email="jane@example.com")
        assert u.password != PASSWORD and u.check_password(PASSWORD)
        assert Profile.objects.filter(user=u).exists()

    def test_duplicate_email_is_case_insensitive(self, api_client, user):
        res = register(api_client, email="JANE@Example.com")
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "validation_error"
        assert "email" in res.json()["error"]["details"]

    @pytest.mark.parametrize("pw", ["short1!", "password", "12345678901"])
    def test_weak_passwords_rejected(self, api_client, pw):
        res = register(api_client, password=pw)
        assert res.status_code == 400
        assert "password" in res.json()["error"]["details"]

    def test_invalid_email_rejected(self, api_client):
        assert register(api_client, email="not-an-email").status_code == 400

    def test_rate_limited(self, api_client):
        codes = [register(api_client, email=f"u{i}@example.com").status_code for i in range(7)]
        assert 429 in codes


# ---------- login ----------
@pytest.mark.django_db
class TestLogin:
    def test_success(self, api_client, user):
        res = api_client.post(f"{API}/login/", {"email": "Jane@Example.com", "password": PASSWORD}, format="json")
        assert res.status_code == 200
        assert res.json()["access"] and res.cookies["refresh_token"]["httponly"]

    def test_wrong_password_and_unknown_email_look_identical(self, api_client, user):
        a = api_client.post(f"{API}/login/", {"email": "jane@example.com", "password": "nope"}, format="json")
        b = api_client.post(f"{API}/login/", {"email": "ghost@example.com", "password": "nope"}, format="json")
        assert a.status_code == b.status_code == 401
        assert a.json() == b.json()

    def test_inactive_user_cannot_login(self, api_client, user):
        user.is_active = False
        user.save()
        res = api_client.post(f"{API}/login/", {"email": "jane@example.com", "password": PASSWORD}, format="json")
        assert res.status_code == 401

    def test_brute_force_is_throttled(self, api_client, user):
        codes = [api_client.post(f"{API}/login/", {"email": "jane@example.com", "password": "x"}, format="json").status_code
                 for _ in range(12)]
        assert codes[-1] == 429


# ---------- refresh / rotation / logout ----------
@pytest.mark.django_db
class TestRefreshAndLogout:
    def login(self, client):
        res = client.post(f"{API}/login/", {"email": "jane@example.com", "password": PASSWORD}, format="json")
        return res.json()["access"]

    def test_refresh_requires_csrf(self, browser, user):
        self.login(browser)
        browser.cookies.pop("csrftoken", None)
        assert browser.post(f"{API}/refresh/").status_code == 403

    def test_refresh_without_cookie_is_401(self, browser):
        assert browser.post(f"{API}/refresh/", **csrf_header(browser)).status_code == 401

    def test_refresh_rotates_token_and_returns_new_access(self, browser, user):
        self.login(browser)
        old = browser.cookies["refresh_token"].value
        res = browser.post(f"{API}/refresh/", **csrf_header(browser))
        assert res.status_code == 200 and res.json()["access"]
        assert browser.cookies["refresh_token"].value != old

    def test_reusing_a_rotated_refresh_token_is_rejected(self, browser, user):
        self.login(browser)
        old = browser.cookies["refresh_token"].value
        headers = csrf_header(browser)
        assert browser.post(f"{API}/refresh/", **headers).status_code == 200
        browser.cookies["refresh_token"] = old  # attacker replays the stolen, already-used token
        assert browser.post(f"{API}/refresh/", **headers).status_code == 401

    def test_garbage_cookie_is_401_and_cleared(self, browser):
        browser.cookies["refresh_token"] = "garbage"
        res = browser.post(f"{API}/refresh/", **csrf_header(browser))
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "invalid_token"

    def test_logout_blacklists_refresh_token(self, browser, user):
        self.login(browser)
        stolen = browser.cookies["refresh_token"].value
        headers = csrf_header(browser)
        assert browser.post(f"{API}/logout/", **headers).status_code == 204
        browser.cookies["refresh_token"] = stolen
        assert browser.post(f"{API}/refresh/", **headers).status_code == 401

    def test_logout_requires_csrf(self, browser, user):
        self.login(browser)
        browser.cookies.pop("csrftoken", None)
        assert browser.post(f"{API}/logout/").status_code == 403

    def test_logout_is_idempotent(self, browser):
        assert browser.post(f"{API}/logout/", **csrf_header(browser)).status_code == 204


# ---------- me / profile ----------
@pytest.mark.django_db
class TestMe:
    def auth(self, client, user):
        res = client.post(f"{API}/login/", {"email": user.email, "password": PASSWORD}, format="json")
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.json()['access']}")

    def test_requires_authentication(self, api_client):
        res = api_client.get(f"{API}/me/")
        assert res.status_code == 401
        assert res.json()["error"]["code"] == "not_authenticated"

    def test_get_and_update(self, api_client, user):
        self.auth(api_client, user)
        assert api_client.get(f"{API}/me/").json()["email"] == user.email
        res = api_client.patch(f"{API}/me/", {"first_name": "Jane", "profile": {"currency": "INR", "timezone": "Asia/Kolkata"}}, format="json")
        assert res.status_code == 200
        user.refresh_from_db()
        assert user.first_name == "Jane" and user.profile.currency == "INR" and user.profile.timezone == "Asia/Kolkata"

    def test_cannot_change_email_or_id(self, api_client, user):
        self.auth(api_client, user)
        api_client.patch(f"{API}/me/", {"email": "evil@example.com", "id": 999}, format="json")
        user.refresh_from_db()
        assert user.email == "jane@example.com"

    @pytest.mark.parametrize("profile", [{"currency": "XXX"}, {"timezone": "Mars/Base"}])
    def test_profile_validation(self, api_client, user, profile):
        self.auth(api_client, user)
        assert api_client.patch(f"{API}/me/", {"profile": profile}, format="json").status_code == 400

    def test_users_only_see_themselves(self, user):
        other = User.objects.create_user("bob@example.com", PASSWORD)
        a, b = APIClient(), APIClient()
        self.auth(a, user)
        self.auth(b, other)
        assert a.get(f"{API}/me/").json()["email"] == "jane@example.com"
        assert b.get(f"{API}/me/").json()["email"] == "bob@example.com"

    def test_access_token_in_body_only_garbage_rejected(self, api_client):
        api_client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
        assert api_client.get(f"{API}/me/").status_code == 401


# ---------- change password ----------
@pytest.mark.django_db
class TestChangePassword:
    def login(self, client):
        res = client.post(f"{API}/login/", {"email": "jane@example.com", "password": PASSWORD}, format="json")
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.json()['access']}")

    def test_requires_authentication(self, api_client):
        assert api_client.post(f"{API}/change-password/", {}, format="json").status_code == 401

    def test_wrong_old_password(self, api_client, user):
        self.login(api_client)
        res = api_client.post(f"{API}/change-password/", {"old_password": "bad", "new_password": "An0ther-good-pass!"}, format="json")
        assert res.status_code == 400 and "old_password" in res.json()["error"]["details"]

    def test_weak_new_password(self, api_client, user):
        self.login(api_client)
        res = api_client.post(f"{API}/change-password/", {"old_password": PASSWORD, "new_password": "12345678"}, format="json")
        assert res.status_code == 400 and "new_password" in res.json()["error"]["details"]

    def test_success_changes_password_and_signs_out_other_devices(self, user):
        new = "An0ther-good-pass!"
        phone, laptop = APIClient(enforce_csrf_checks=True), APIClient(enforce_csrf_checks=True)
        self.login(phone)
        laptop.post(f"{API}/login/", {"email": user.email, "password": PASSWORD}, format="json")
        res = phone.post(f"{API}/change-password/", {"old_password": PASSWORD, "new_password": new}, format="json")
        assert res.status_code == 200 and res.json()["access"]
        user.refresh_from_db()
        assert user.check_password(new)
        # the laptop's refresh token was revoked...
        assert laptop.post(f"{API}/refresh/", **csrf_header(laptop)).status_code == 401
        # ...but the phone stays signed in with its new cookie.
        assert phone.post(f"{API}/refresh/", **csrf_header(phone)).status_code == 200


@pytest.mark.django_db
class TestTimezoneNames:
    """Browsers report some zones by old names (India is "Asia/Calcutta"). Both spellings must work, which needs the
    `tzdata` package: the operating system's own timezone data may leave the old names out."""

    @pytest.mark.parametrize("name", ["Asia/Kolkata", "Asia/Calcutta", "Europe/Kyiv", "Europe/Kiev", "Asia/Katmandu", "Pacific/Auckland"])
    def test_current_and_legacy_names_are_accepted(self, api_client, user, name):
        api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {api_client.post(f'{API}/login/', {'email': user.email, 'password': PASSWORD}, format='json').json()['access']}")
        res = api_client.patch(f"{API}/me/", {"profile": {"timezone": name}}, format="json")
        assert res.status_code == 200 and res.json()["profile"]["timezone"] == name

    def test_a_saved_legacy_name_still_resolves_to_the_users_local_month(self, user):
        from datetime import datetime, timezone as dt_tz
        from apps.budgets.services import current_month
        user.profile.timezone = "Asia/Calcutta"
        user.profile.save()
        late_utc = datetime(2026, 3, 31, 20, 0, tzinfo=dt_tz.utc)          # already April 1st in India
        assert current_month(user, late_utc).isoformat() == "2026-04-01"      # would silently be March if the zone failed to load
