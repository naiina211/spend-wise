import logging
from datetime import date
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

from django.db.models import Sum

from apps.notifications.models import NotificationType
from apps.notifications.services import notify
from common.money import ZERO, money

logger = logging.getLogger(__name__)
DAYS_PER_MONTH = Decimal("30.4375")
ACTIVE, COMPLETED, OVERDUE = "active", "completed", "overdue"


def goal_metrics(target: Decimal, saved: Decimal, target_date: date | None, start_date: date, today: date) -> dict:
    """Everything derived about a goal, as a pure function of its numbers (easy to test).

    * status: completed once saved >= target; overdue if the date has passed first; otherwise active.
    * percent_complete: rounded DOWN and capped at 100, so 100.0 always means genuinely done (99.99% never shows as 100).
    * required_monthly: what must be saved per month from now to finish on time (active goals with a date).
    * on_track: saved is at least the straight-line schedule from the goal's creation date to its target date.
    """
    remaining = max(target - saved, ZERO)
    if saved >= target:
        status = COMPLETED
    elif target_date and target_date < today:
        status = OVERDUE
    else:
        status = ACTIVE
    percent = min(float((saved / target * 100).quantize(Decimal("0.1"), rounding=ROUND_DOWN)), 100.0)
    days_left = (target_date - today).days if target_date else None

    required_monthly = on_track = None
    if status == ACTIVE and target_date:
        months_left = max(Decimal(days_left) / DAYS_PER_MONTH, Decimal(1))
        required_monthly = (remaining / months_left).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        total_days = (target_date - start_date).days
        if total_days > 0:
            elapsed = min(max((today - start_date).days, 0), total_days)
            on_track = saved >= target * Decimal(elapsed) / Decimal(total_days)
        else:
            on_track = False  # created with a deadline of "today" and not yet saved
    return {"saved": saved, "remaining": remaining, "percent_complete": percent, "status": status,
            "days_left": days_left, "required_monthly": required_monthly, "on_track": on_track}


def check_completion(goal) -> None:
    """Notify (once per goal, enforced by the notification's dedupe key) when a goal is reached."""
    try:
        saved = goal.contributions.aggregate(total=Sum("amount"))["total"] or ZERO
        if saved >= goal.target_amount:
            currency = getattr(getattr(goal.user, "profile", None), "currency", "USD")
            notify(goal.user, NotificationType.GOAL_COMPLETED, f"Goal reached: {goal.name}",
                   f"You've reached your savings goal '{goal.name}' with {currency} {saved:,.2f} saved. Well done!",
                   dedupe_key=f"goal:{goal.id}:completed",
                   metadata={"goal_id": goal.id, "saved": money(saved), "target": money(goal.target_amount)})
    except Exception:  # noqa: BLE001  (a notification problem must never fail the contribution)
        logger.exception("Goal completion check failed")
