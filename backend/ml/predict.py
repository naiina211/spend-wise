"""The one entry point: monthly totals in, a forecast (or a clear reason there is none) out."""
from collections.abc import Mapping
from datetime import date

import numpy as np

from .config import MIN_MONTHS, RECENT_WINDOW
from .data import build_monthly_series, months_since_last_data, months_with_data
from .evaluate import error_metrics, walk_forward
from .models import BASELINE, candidates_for


def _insufficient(reason: str, available: int, required: int) -> dict:
    return {"status": "insufficient_data", "reason": reason, "months_available": available, "months_required": required}


def forecast(totals: Mapping[date, float], current_month: date, *, min_months: int = MIN_MONTHS) -> dict:
    """Predict total spending for `current_month` (the month that has not finished yet).

    `totals` maps the first day of a month to that month's total expenses. Returns either
    {"status": "insufficient_data", ...} or {"status": "ok", ...} with the prediction, how it was chosen, how
    well it did on past months, and the month-by-month history to draw.
    """
    series = build_monthly_series(totals, current_month)
    available = months_with_data(series)
    if available < min_months:
        return _insufficient("not_enough_history", available, min_months)
    if months_since_last_data(series) >= RECENT_WINDOW:
        return _insufficient("inactive", available, min_months)       # old data says little about next month

    y = series.to_numpy(dtype=float)
    forecasters = candidates_for(len(y))
    start, backtests = walk_forward(y, forecasters)
    actual = y[start:]
    scored = {f.name: error_metrics(actual, backtests[f.name]) for f in forecasters}
    chosen = min(forecasters, key=lambda f: scored[f.name]["mae"])        # min() keeps the first (simplest) on a tie

    prediction = max(0.0, chosen.predict_next(y))                          # now fit on everything we have
    if not np.isfinite(prediction):                                        # never hand a NaN to a user
        chosen, prediction = next(f for f in forecasters if f.name == BASELINE), float(y[-1])

    metrics, baseline = scored[chosen.name], scored[BASELINE]
    improvement = None if baseline["mae"] == 0 else round((baseline["mae"] - metrics["mae"]) / baseline["mae"] * 100, 1)
    months = [str(p) for p in series.index]
    return {
        "status": "ok",
        "target_month": str(series.index[-1] + 1),
        "predicted": round(prediction, 2),
        "typical_error": round(metrics["mae"], 2),
        "model": {"name": chosen.name, "label": chosen.label, "description": chosen.description},
        "metrics": {"mae": round(metrics["mae"], 2), "rmse": round(metrics["rmse"], 2),
                    "mape": None if metrics["mape"] is None else round(metrics["mape"], 1),
                    "backtest_months": len(actual), "baseline_mae": round(baseline["mae"], 2), "improvement_percent": improvement},
        "candidates": [{"name": f.name, "label": f.label, "mae": round(scored[f.name]["mae"], 2)} for f in forecasters],
        "history": [{"month": m, "actual": round(float(a), 2),
                     "predicted": round(float(backtests[chosen.name][i - start]), 2) if i >= start else None}
                    for i, (m, a) in enumerate(zip(months, y))],
        "months_used": len(y), "months_with_data": available, "gap_months": len(y) - available,
        "trained_from": months[0], "trained_to": months[-1],
    }
