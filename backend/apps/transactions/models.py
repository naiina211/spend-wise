from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower

from common.models import TimeStampedModel


class TransactionType(models.TextChoices):
    INCOME = "income", "Income"
    EXPENSE = "expense", "Expense"


class Category(TimeStampedModel):
    """A category is either a shared, read-only system row (user is NULL) or a user's custom row."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.CASCADE,
                             related_name="categories")
    name = models.CharField(max_length=50)
    type = models.CharField(max_length=7, choices=TransactionType.choices)
    icon = models.CharField(max_length=30, default="tag", help_text="lucide-react icon name")
    color = models.CharField(max_length=7, default="#64748B",
                             validators=[RegexValidator(r"^#[0-9A-Fa-f]{6}$", "Use a hex colour like #4F46E5.")])

    class Meta:
        verbose_name_plural = "categories"
        ordering = ["type", "name"]
        constraints = [
            # Case-insensitive uniqueness, separately for each user's custom rows and for the system rows.
            models.UniqueConstraint(Lower("name"), "type", "user", condition=Q(user__isnull=False),
                                    name="uniq_user_category"),
            models.UniqueConstraint(Lower("name"), "type", condition=Q(user__isnull=True),
                                    name="uniq_system_category"),
        ]

    @property
    def is_system(self) -> bool:
        return self.user_id is None

    def __str__(self):
        return f"{self.name} ({self.type})"


class PaymentMethod(models.TextChoices):
    CASH = "cash", "Cash"
    DEBIT_CARD = "debit_card", "Debit card"
    CREDIT_CARD = "credit_card", "Credit card"
    BANK_TRANSFER = "bank_transfer", "Bank transfer"
    UPI = "upi", "UPI"
    WALLET = "wallet", "Digital wallet"
    OTHER = "other", "Other"


class Transaction(TimeStampedModel):
    """`type` duplicates `category.type` on purpose so aggregates need no join; the serializer keeps them
    consistent and Category.type is immutable once created."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="transactions")
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="transactions")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    type = models.CharField(max_length=7, choices=TransactionType.choices)
    description = models.CharField(max_length=255)
    date = models.DateField()
    payment_method = models.CharField(max_length=20, choices=PaymentMethod.choices, default=PaymentMethod.OTHER)
    notes = models.TextField(blank=True)
    # Set only on transactions generated from a recurring rule. Deleting the rule keeps the history.
    recurring_source = models.ForeignKey("recurring.RecurringTransaction", null=True, blank=True, editable=False,
                                         on_delete=models.SET_NULL, related_name="generated_transactions")

    class Meta:
        ordering = ["-date", "-id"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="transaction_amount_positive"),
            # THE idempotency guarantee: one rule can produce at most one transaction per date, enforced by the database.
            models.UniqueConstraint(fields=["recurring_source", "date"], condition=Q(recurring_source__isnull=False),
                                    name="uniq_recurring_occurrence"),
        ]
        indexes = [
            models.Index(fields=["user", "-date"], name="tx_user_date_idx"),
            models.Index(fields=["user", "type", "date"], name="tx_user_type_date_idx"),
            models.Index(fields=["user", "category", "date"], name="tx_user_cat_date_idx"),
        ]

    def __str__(self):
        return f"{self.date} {self.type} {self.amount}"
