from datetime import date, datetime
from zoneinfo import ZoneInfo

from django.utils import timezone


def user_today(user, now: datetime | None = None) -> date:
    """'Today' in the user's own timezone (a user in Asia/Kolkata is in tomorrow while UTC is still today)."""
    now = now or timezone.now()
    try:
        tz = ZoneInfo(user.profile.timezone)
    except Exception:
        tz = ZoneInfo("UTC")
    return now.astimezone(tz).date()


def add_months(d: date, n: int) -> date:
    """First day of the month that is n months after d's month."""
    year, month0 = divmod(d.year * 12 + d.month - 1 + n, 12)
    return date(year, month0 + 1, 1)


def month_range(start: date, end: date) -> list[date]:
    """First-of-month dates from start's month through end's month, inclusive."""
    months, cursor, last = [], start.replace(day=1), end.replace(day=1)
    while cursor <= last:
        months.append(cursor)
        cursor = add_months(cursor, 1)
    return months
