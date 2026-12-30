"""Preprocessing: from raw monthly totals to a clean, continuous monthly series."""
from collections.abc import Mapping
from datetime import date

import pandas as pd

from .config import MAX_HISTORY_MONTHS


def build_monthly_series(totals: Mapping[date, float], current_month: date) -> pd.Series:
    """Monthly expense totals as a continuous series of COMPLETE months.

    * The current (partial) month and anything later is dropped: half a month of spending would look like a
      sudden fall and teach the model the wrong thing.
    * Months between the first and last month that have no expenses become 0.0, so every step in the series
      is exactly one month. (They are counted separately: see `months_with_data`.)
    * Only the most recent MAX_HISTORY_MONTHS are kept.
    """
    cutoff = pd.Period(current_month, freq="M")
    kept = {pd.Period(month, freq="M"): float(total) for month, total in totals.items() if pd.Period(month, freq="M") < cutoff and float(total) > 0}
    if not kept:
        return pd.Series(dtype=float, index=pd.PeriodIndex([], freq="M"))
    periods = sorted(kept)
    series = pd.Series([kept[p] for p in periods], index=pd.PeriodIndex(periods, freq="M"), dtype=float)
    full = pd.period_range(series.index.min(), cutoff - 1, freq="M")
    return series.reindex(full, fill_value=0.0).iloc[-MAX_HISTORY_MONTHS:]


def months_with_data(series: pd.Series) -> int:
    return int((series > 0).sum())


def months_since_last_data(series: pd.Series) -> int | None:
    """How many months ago the latest month with spending was, counted from the last complete month (0 = that month)."""
    with_data = series[series > 0]
    return None if with_data.empty else int(series.index[-1].ordinal - with_data.index[-1].ordinal)
