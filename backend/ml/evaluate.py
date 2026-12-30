"""Honest evaluation: walk-forward backtesting. Each month is predicted using ONLY the months before it, exactly
as a real forecast would be, and compared with what actually happened. No month is ever used to predict itself
or anything before it (there is a test for that)."""
import numpy as np

from .config import MIN_TRAIN_MONTHS
from .models import Forecaster


def backtest_start(forecasters: list[Forecaster]) -> int:
    return max(MIN_TRAIN_MONTHS, *(f.min_history for f in forecasters))


def walk_forward(y: np.ndarray, forecasters: list[Forecaster]) -> tuple[int, dict[str, np.ndarray]]:
    """Returns (index of the first backtested month, {model name: predictions for months start..n-1}).
    Predictions are floored at zero: nobody spends a negative amount."""
    start = backtest_start(forecasters)
    out = {f.name: np.array([max(0.0, f.predict_next(y[:i])) for i in range(start, len(y))]) for f in forecasters}
    return start, out


def error_metrics(actual: np.ndarray, predicted: np.ndarray) -> dict:
    """MAE: the typical miss in currency. RMSE: like MAE but punishes big misses more. MAPE: the miss as a share of
    what was spent (months with no spending are left out of it, as they would divide by zero)."""
    errors = actual - predicted
    nonzero = actual > 0
    return {
        "mae": float(np.abs(errors).mean()),
        "rmse": float(np.sqrt((errors ** 2).mean())),
        "mape": float((np.abs(errors[nonzero]) / actual[nonzero]).mean() * 100) if nonzero.any() else None,
    }
