"""Read-only aggregations over a user's transactions. Everything is computed from real rows, so the
dashboard, charts and exports can never disagree with the transaction list."""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth, TruncWeek

from apps.budgets import services as budget_services
from apps.transactions.models import Transaction
from common.money import ZERO, pct_change, percent
from common.timeutils import add_months, month_range, user_today


def _own(user, start: date, end: date):
    """Transactions in [start, end] (both inclusive), the user's own only."""
    return Transaction.objects.filter(user=user, date__gte=start, date__lte=end).order_by()


def totals(user, start: date, end: date) -> tuple[Decimal, Decimal]:
    """(income, expenses) in one query."""
    agg = _own(user, start, end).aggregate(income=Sum("amount", filter=Q(type="income")),
                                           expenses=Sum("amount", filter=Q(type="expense")))
    return agg["income"] or ZERO, agg["expenses"] or ZERO


def month_end(month: date) -> date:
    return add_months(month, 1) - timedelta(days=1)


def category_totals(user, start: date, end: date, type_: str = "expense") -> list[dict]:
    rows = (_own(user, start, end).filter(type=type_)
            .values("category_id", "category__name", "category__icon", "category__color")
            .annotate(total=Sum("amount"), count=Count("id")).order_by("-total", "category__name"))
    return [{"category": {"id": r["category_id"], "name": r["category__name"], "icon": r["category__icon"],
                          "color": r["category__color"]}, "total": r["total"], "count": r["count"]} for r in rows]


def monthly_series(user, start: date, end: date) -> list[dict]:
    """One row per calendar month in the range (gaps filled with zeros). Edge months only count the
    part of the month that falls inside [start, end]."""
    rows = (_own(user, start, end).annotate(m=TruncMonth("date")).values("m")
            .annotate(income=Sum("amount", filter=Q(type="income")), expenses=Sum("amount", filter=Q(type="expense"))))
    by_month = {r["m"]: r for r in rows}
    series = []
    for month in month_range(start, end):
        row = by_month.get(month, {})
        income, expenses = row.get("income") or ZERO, row.get("expenses") or ZERO
        series.append({"month": month, "income": income, "expenses": expenses, "savings": income - expenses})
    return series


def weekly_series(user, start: date, end: date) -> list[dict]:
    """One row per ISO week (Monday start), gaps filled."""
    rows = (_own(user, start, end).annotate(w=TruncWeek("date")).values("w")
            .annotate(income=Sum("amount", filter=Q(type="income")), expenses=Sum("amount", filter=Q(type="expense"))))
    by_week = {r["w"]: r for r in rows}
    cursor, series = start - timedelta(days=start.weekday()), []
    while cursor <= end:
        row = by_week.get(cursor, {})
        series.append({"week_start": cursor, "income": row.get("income") or ZERO, "expenses": row.get("expenses") or ZERO})
        cursor += timedelta(days=7)
    return series


def default_month_range(user) -> tuple[date, date]:
    today = user_today(user)
    return add_months(today, -5), today  # last 6 months including the current one


def default_week_range(user) -> tuple[date, date]:
    today = user_today(user)
    return today - timedelta(days=today.weekday()) - timedelta(weeks=7), today  # last 8 weeks


def savings_percent(income: Decimal, expenses: Decimal) -> float | None:
    return percent(income - expenses, income)  # None without income; negative when overspending


def month_context(user, month: date) -> dict:
    """Everything the dashboard and the insights engine need for one month (about 7 queries)."""
    prev = add_months(month, -1)
    income, expenses = totals(user, month, month_end(month))
    prev_income, prev_expenses = totals(user, prev, month_end(prev))
    return {
        "user": user, "month": month, "previous_month": prev,
        "currency": getattr(getattr(user, "profile", None), "currency", "USD"),
        "income": income, "expenses": expenses, "prev_income": prev_income, "prev_expenses": prev_expenses,
        "categories": category_totals(user, month, month_end(month)),
        "prev_categories": category_totals(user, prev, month_end(prev)),
        "budget": budget_services.budget_summary(user, month),
    }


def change_block(current: Decimal, previous: Decimal) -> dict:
    return {"current": current, "previous": previous, "change_percent": pct_change(current, previous)}
