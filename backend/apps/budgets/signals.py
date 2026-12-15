from datetime import date

from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.transactions.models import Transaction

from . import services


@receiver(post_save, sender=Transaction)
def check_budgets_after_expense(sender, instance, raw=False, **kwargs):
    """Lives in the budgets app so `transactions` never needs to know budgets exist."""
    if raw or instance.type != "expense":
        return
    tx_date = date.fromisoformat(instance.date) if isinstance(instance.date, str) else instance.date
    services.safe(services.evaluate_after_expense, instance.user, instance.category_id, tx_date.replace(day=1))
