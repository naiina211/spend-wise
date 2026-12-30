"""Connects the (Django-free) `ml` package to a user's real transactions and shapes the API response."""
from datetime import date
from decimal import Decimal

from django.db.models import Sum
from django.db.models.functions import TruncMonth

from apps.transactions.models import Transaction
from common.money import money
from common.timeutils import add_months, user_today
from ml.config import MAX_HISTORY_MONTHS, RECENT_WINDOW
from ml.predict import forecast

ZERO = Decimal("0")


def monthly_expense_totals(user, current_month: date) -> dict[date, Decimal]:
    """One grouped query: this user's expense total for each complete month in the last 36 months."""
    rows = (Transaction.objects.filter(user=user, type="expense", date__gte=add_months(current_month, -MAX_HISTORY_MONTHS), date__lt=current_month)
            .order_by().annotate(month=TruncMonth("date")).values("month").annotate(total=Sum("amount")))
    return {r["month"]: r["total"] for r in rows}


def _cents(value: float) -> Decimal:
    return Decimal(str(round(value, 2)))


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _unavailable_message(result: dict) -> str:
    if result["reason"] == "inactive":
        return (f"You haven't recorded any expenses in the last {RECENT_WINDOW} complete months, so a forecast built on older history "
                "would be unreliable. Add your recent expenses and it will appear.")
    missing = result["months_required"] - result["months_available"]
    return (f"Forecasts need at least {result['months_required']} months of recorded expenses, and you have {result['months_available']}. "
            f"Keep recording your spending and a forecast will appear after {_plural(missing, 'more month')}.")


def build_prediction(user) -> dict:
    """Expected spending for the month this user is in now, or a clear reason why there is no forecast yet."""
    current_month = user_today(user).replace(day=1)
    totals = monthly_expense_totals(user, current_month)
    result = forecast({month: float(total) for month, total in totals.items()}, current_month)
    if result["status"] != "ok":
        return {**result, "message": _unavailable_message(result)}

    exact = {month.strftime("%Y-%m"): total for month, total in totals.items()}   # exact amounts for the "actual" figures
    predicted, error = _cents(result["predicted"]), _cents(result["typical_error"])
    metrics = result["metrics"]
    return {
        "status": "ok",
        "target_month": result["target_month"],
        "predicted_expenses": money(predicted),
        "typical_error": money(error),
        "range": {"low": money(max(ZERO, predicted - error)), "high": money(predicted + error)},
        "model": result["model"],
        "metrics": {"mae": money(_cents(metrics["mae"])), "rmse": money(_cents(metrics["rmse"])), "mape": metrics["mape"],
                    "backtest_months": metrics["backtest_months"], "baseline_mae": money(_cents(metrics["baseline_mae"])),
                    "improvement_percent": metrics["improvement_percent"]},
        "candidates": [{**c, "mae": money(_cents(c["mae"]))} for c in result["candidates"]],
        "history": [{"month": h["month"], "actual": money(exact.get(h["month"], ZERO)),
                     "predicted": None if h["predicted"] is None else money(_cents(h["predicted"]))} for h in result["history"]],
        "months_used": result["months_used"], "months_with_data": result["months_with_data"], "gap_months": result["gap_months"],
        "trained_from": result["trained_from"], "trained_to": result["trained_to"],
    }
