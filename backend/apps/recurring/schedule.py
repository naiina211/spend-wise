"""Pure date arithmetic for recurrence. No database, easy to test."""
import calendar
from datetime import date, timedelta

from common.timeutils import add_months

DAILY, WEEKLY, MONTHLY, YEARLY = "daily", "weekly", "monthly", "yearly"


def nth_occurrence(start: date, frequency: str, n: int) -> date:
    """The n-th occurrence (0 = the start date itself), always computed from the original start date.

    Computing from the anchor instead of stepping from the previous date prevents drift: a monthly rule
    starting on Jan 31 gives Feb 28, then Mar 31 (not Mar 28), then Apr 30.
    """
    if frequency == DAILY:
        return start + timedelta(days=n)
    if frequency == WEEKLY:
        return start + timedelta(weeks=n)
    months = n if frequency == MONTHLY else 12 * n if frequency == YEARLY else None
    if months is None:
        raise ValueError(f"Unknown frequency: {frequency}")
    first = add_months(start, months)
    return first.replace(day=min(start.day, calendar.monthrange(first.year, first.month)[1]))
