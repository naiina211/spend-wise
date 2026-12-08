from django.contrib.auth.models import AbstractUser, BaseUserManager
from django.db import models

from common.models import TimeStampedModel


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create(self, email, password, **extra):
        if not email:
            raise ValueError("Email is required.")
        user = self.model(email=self.normalize_email(email).lower(), **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        return self._create(email, password, **extra)


class User(AbstractUser):
    """Email-based login. Defined in Phase 0 because swapping the user model later is painful.

    Profile, registration and auth endpoints arrive in Phase 1.
    """

    username = None
    email = models.EmailField(unique=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS: list[str] = []

    objects = UserManager()

    def __str__(self):
        return self.email


class Profile(TimeStampedModel):
    """Per-user preferences. Created automatically with the user (see signals.py)."""

    CURRENCIES = [
        ("USD", "US Dollar"), ("EUR", "Euro"), ("GBP", "British Pound"), ("INR", "Indian Rupee"),
        ("JPY", "Japanese Yen"), ("AUD", "Australian Dollar"), ("CAD", "Canadian Dollar"),
        ("CHF", "Swiss Franc"), ("CNY", "Chinese Yuan"), ("SGD", "Singapore Dollar"),
        ("AED", "UAE Dirham"),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    currency = models.CharField(max_length=3, choices=CURRENCIES, default="USD")
    timezone = models.CharField(max_length=64, default="UTC")

    def __str__(self):
        return f"Profile<{self.user.email}>"
