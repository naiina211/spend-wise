from django.conf import settings
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower

from common.models import TimeStampedModel


class SavingsGoal(TimeStampedModel):
    """A target to save towards. There is deliberately no stored 'saved' or 'status' column: both are
    derived from the contributions, so they can never disagree with them."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="savings_goals")
    name = models.CharField(max_length=100)
    target_amount = models.DecimalField(max_digits=12, decimal_places=2)
    target_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["target_date", "id"]
        constraints = [
            models.CheckConstraint(condition=Q(target_amount__gt=0), name="goal_target_positive"),
            models.UniqueConstraint(Lower("name"), "user", name="uniq_goal_name_per_user"),
        ]
        indexes = [models.Index(fields=["user", "target_date"], name="goal_user_date_idx")]

    def __str__(self):
        return self.name


class SavingsContribution(TimeStampedModel):
    goal = models.ForeignKey(SavingsGoal, on_delete=models.CASCADE, related_name="contributions")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    date = models.DateField()
    note = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ["-date", "-id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="contribution_amount_positive")]
        indexes = [models.Index(fields=["goal", "-date"], name="contrib_goal_date_idx")]

    def __str__(self):
        return f"{self.amount} on {self.date}"
