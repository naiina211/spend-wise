from django.conf import settings
from django.db import models
from django.db.models import Q

from common.models import TimeStampedModel


class NotificationType(models.TextChoices):
    BUDGET_WARNING = "budget_warning", "Budget threshold reached"
    BUDGET_EXCEEDED = "budget_exceeded", "Budget exceeded"
    RECURRING_GENERATED = "recurring_generated", "Recurring transaction generated"
    MONTHLY_SUMMARY = "monthly_summary", "Monthly summary available"
    GOAL_COMPLETED = "goal_completed", "Savings goal reached"


class Notification(TimeStampedModel):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=30, choices=NotificationType.choices)
    title = models.CharField(max_length=120)
    message = models.CharField(max_length=500)
    is_read = models.BooleanField(default=False)
    # Same key + same user = same event. This is what makes "fire once" a database guarantee.
    dedupe_key = models.CharField(max_length=120, null=True, blank=True)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "dedupe_key"], condition=Q(dedupe_key__isnull=False),
                                    name="uniq_notification_dedupe"),
        ]
        indexes = [models.Index(fields=["user", "is_read", "-created_at"], name="notif_user_read_idx")]

    def __str__(self):
        return f"{self.type}: {self.title}"
