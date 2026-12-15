from datetime import date

from django.conf import settings
from django.db import models
from django.db.models import Q

from common.models import TimeStampedModel


class Budget(TimeStampedModel):
    """A monthly spending limit. category=NULL means the overall budget for that month."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="budgets")
    category = models.ForeignKey("transactions.Category", null=True, blank=True, on_delete=models.CASCADE,
                                 related_name="budgets")
    month = models.DateField(help_text="Always the 1st of the month")
    amount = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ["-month", "category__name"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="budget_amount_positive"),
            models.UniqueConstraint(fields=["user", "category", "month"], condition=Q(category__isnull=False),
                                    name="uniq_category_budget_per_month"),
            # NULLs are distinct in a plain unique constraint, so the overall budget needs its own.
            models.UniqueConstraint(fields=["user", "month"], condition=Q(category__isnull=True),
                                    name="uniq_overall_budget_per_month"),
        ]
        indexes = [models.Index(fields=["user", "month"], name="budget_user_month_idx")]

    def save(self, *args, **kwargs):
        if isinstance(self.month, str):  # accept "2026-03-01" as well as a date object
            self.month = date.fromisoformat(self.month)
        self.month = self.month.replace(day=1)
        super().save(*args, **kwargs)

    @property
    def label(self) -> str:
        return "overall monthly budget" if self.category_id is None else f"{self.category.name} budget"

    def __str__(self):
        return f"{self.label} {self.month:%Y-%m}"
