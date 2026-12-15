"""Budget business logic. Spending is always *computed* from transactions, never stored, so it
cannot drift when transactions are edited or deleted."""
import logging
from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo

from django.db.models import Q, Sum
from django.utils import timezone

from apps.notifications.models import NotificationType
from apps.notifications.services import notify
from apps.transactions.models import Transaction

from .models import Budget

logger = logging.getLogger(__name__)

WARNING_PERCENT = 80
OK, WARNING, EXCEEDED = "ok", "warning", "exceeded"


def current_month(user, now: datetime | None = None) -> date:
    """First day of 'this month' in the user's own timezone (a user in Asia/Kolkata is already in
    tomorrow while UTC is still today)."""
    now = now or timezone.now()
    try:
        tz = ZoneInfo(user.profile.timezone)
    except Exception:
        tz = ZoneInfo("UTC")
    return now.astimezone(tz).date().replace(day=1)


def month_bounds(month: date) -> tuple[date, date]:
    """[start, end): the end is the 1st of the next month, so every date in the month is covered."""
    start = month.replace(day=1)
    end = date(start.year + 1, 1, 1) if start.month == 12 else date(start.year, start.month + 1, 1)
    return start, end


def budget_status(spent: Decimal, amount: Decimal) -> str:
    # Integer-style comparisons on Decimals: exactly 80.00% counts as a warning, no rounding surprises.
    if spent >= amount:
        return EXCEEDED
    if spent * 100 >= amount * WARNING_PERCENT:
        return WARNING
    return OK


def money(value: Decimal) -> str:
    """Money crosses the API as a 2-decimal string, never a float (matches the serializers)."""
    return f"{value:.2f}"


def usage(spent: Decimal, amount: Decimal) -> dict:
    return {
        "amount": money(amount),
        "spent": money(spent),
        "remaining": money(amount - spent),  # negative once exceeded
        "percent_used": float((spent / amount * 100).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)),
        "status": budget_status(spent, amount),
    }


def spending_by_category(user, month: date) -> dict[int, Decimal]:
    """One grouped query for the whole month (uses the (user, type, date) index)."""
    start, end = month_bounds(month)
    rows = (Transaction.objects.filter(user=user, type="expense", date__gte=start, date__lt=end)
            .values("category_id").annotate(total=Sum("amount")))
    return {r["category_id"]: r["total"] for r in rows}


def budget_summary(user, month: date) -> dict:
    """Planned vs actual for one month: 2 queries regardless of how many budgets exist."""
    budgets = list(Budget.objects.filter(user=user, month=month).select_related("category"))
    spending = spending_by_category(user, month)
    total_spent = sum(spending.values(), Decimal("0"))
    overall, categories = None, []
    for b in budgets:
        if b.category_id is None:
            overall = {"budget_id": b.id, **usage(total_spent, b.amount)}
        else:
            categories.append({
                "budget_id": b.id,
                "category": {"id": b.category_id, "name": b.category.name, "icon": b.category.icon,
                             "color": b.category.color},
                **usage(spending.get(b.category_id, Decimal("0")), b.amount),
            })
    categories.sort(key=lambda c: c["category"]["name"])
    return {"month": month.strftime("%Y-%m"), "total_spent": money(total_spent), "overall": overall,
            "categories": categories}


# ---------------- alerts ----------------
def _currency(user) -> str:
    try:
        return user.profile.currency
    except Exception:
        return "USD"


def _check_budget(budget: Budget, spent: Decimal) -> None:
    status = budget_status(spent, budget.amount)
    if status == OK:
        return
    user = budget.user
    pct = usage(spent, budget.amount)["percent_used"]
    month_label = f"{budget.month:%B %Y}"
    figures = f"{_currency(user)} {spent:,.2f} of {budget.amount:,.2f}"
    meta = {"budget_id": budget.id, "category_id": budget.category_id, "month": f"{budget.month:%Y-%m}",
            "percent_used": pct}
    if status == EXCEEDED:
        notify(user, NotificationType.BUDGET_EXCEEDED, f"{budget.label.capitalize()} exceeded",
               f"You've exceeded your {budget.label} for {month_label} ({figures}).",
               dedupe_key=f"budget:{budget.id}:exceeded", metadata=meta)
    else:
        notify(user, NotificationType.BUDGET_WARNING, f"{budget.label.capitalize()} at {pct:g}%",
               f"You've used {pct:g}% of your {budget.label} for {month_label} ({figures}).",
               dedupe_key=f"budget:{budget.id}:warning", metadata=meta)


def evaluate_budget(budget: Budget) -> None:
    """Called when a budget is created or its amount changes (it may already be over the limit)."""
    spending = spending_by_category(budget.user, budget.month)
    spent = sum(spending.values(), Decimal("0")) if budget.category_id is None else spending.get(budget.category_id, Decimal("0"))
    _check_budget(budget, spent)


def evaluate_after_expense(user, category_id: int, month: date) -> None:
    """Called after an expense is saved: checks the category's budget and the overall budget."""
    budgets = list(Budget.objects.filter(user=user, month=month.replace(day=1))
                   .filter(Q(category_id=category_id) | Q(category__isnull=True)).select_related("category", "user"))
    if not budgets:
        return
    spending = spending_by_category(user, month)
    total = sum(spending.values(), Decimal("0"))
    for b in budgets:
        _check_budget(b, total if b.category_id is None else spending.get(b.category_id, Decimal("0")))


def safe(fn, *args):
    """Alerts must never break the write that triggered them."""
    try:
        fn(*args)
    except Exception:  # noqa: BLE001
        logger.exception("Budget alert evaluation failed")
