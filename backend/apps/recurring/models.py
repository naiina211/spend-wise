from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.transactions.models import PaymentMethod, TransactionType
from common.models import TimeStampedModel

from .schedule import nth_occurrence


class Frequency(models.TextChoices):
    DAILY = "daily", "Daily"
    WEEKLY = "weekly", "Weekly"
    MONTHLY = "monthly", "Monthly"
    YEARLY = "yearly", "Yearly"


class RecurringTransaction(TimeStampedModel):
    """A rule that generates a real Transaction on each due date.

    The schedule is `start_date` + `occurrences_generated` (how many have been handled so far).
    `next_due_date` is a stored copy of the next occurrence so the job can find due rules with an index.
    """

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="recurring_transactions")
    category = models.ForeignKey("transactions.Category", on_delete=models.PROTECT, related_name="recurring_transactions")
    type = models.CharField(max_length=7, choices=TransactionType.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    description = models.CharField(max_length=255)
    payment_method = models.CharField(max_length=20, choices=PaymentMethod.choices, default=PaymentMethod.OTHER)
    notes = models.TextField(blank=True)
    frequency = models.CharField(max_length=10, choices=Frequency.choices)
    start_date = models.DateField()
    end_date = models.DateField(null=True, blank=True)
    occurrences_generated = models.PositiveIntegerField(default=0)
    next_due_date = models.DateField()
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["next_due_date", "id"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="recurring_amount_positive"),
            models.CheckConstraint(condition=Q(end_date__isnull=True) | Q(end_date__gte=models.F("start_date")),
                                   name="recurring_end_after_start"),
        ]
        indexes = [
            models.Index(fields=["is_active", "next_due_date"], name="rec_active_due_idx"),  # the job's query
            models.Index(fields=["user", "next_due_date"], name="rec_user_due_idx"),
        ]

    def save(self, *args, **kwargs):
        if self._state.adding and not self.next_due_date:
            self.next_due_date = nth_occurrence(self.start_date, self.frequency, self.occurrences_generated)
        super().save(*args, **kwargs)

    @property
    def status(self) -> str:
        if self.end_date and self.next_due_date > self.end_date:
            return "completed"
        return "active" if self.is_active else "paused"

    def __str__(self):
        return f"{self.description} ({self.frequency})"
