"""Money and percentage helpers shared by every app, so formatting is identical across the API."""
from decimal import ROUND_HALF_UP, Decimal

ZERO = Decimal("0")
_ONE_DP = Decimal("0.1")


def money(value: Decimal) -> str:
    """Money crosses the API as a 2-decimal string, never a float."""
    return f"{value:.2f}"


def percent(part: Decimal, whole: Decimal) -> float | None:
    """part as a percentage of whole, rounded half-up to 1 decimal. None when whole is zero."""
    if not whole:
        return None
    return float((part / whole * 100).quantize(_ONE_DP, rounding=ROUND_HALF_UP))


def pct_change(current: Decimal, previous: Decimal) -> float | None:
    """Percentage change from previous to current. None when there is no baseline (previous is zero)."""
    if not previous:
        return None
    return float(((current - previous) / previous * 100).quantize(_ONE_DP, rounding=ROUND_HALF_UP))
