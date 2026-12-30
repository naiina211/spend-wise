"""Pure tests of the forecasting package: no database, no Django."""
import math
from datetime import date

import numpy as np
import pandas as pd
import pytest

from ml.config import MAX_HISTORY_MONTHS, MIN_MONTHS
from ml.data import build_monthly_series, months_since_last_data, months_with_data
from ml.evaluate import error_metrics, walk_forward
from ml.models import CANDIDATES, candidates_for
from ml.predict import forecast

CURRENT = date(2027, 1, 1)           # the month that has not finished yet; 2026-12 is the last complete month


def months_back(n, current=CURRENT):
    """n complete months ending right before `current`, oldest first, as first-of-month dates."""
    index = current.year * 12 + current.month - 1
    return [date((index - k) // 12, (index - k) % 12 + 1, 1) for k in range(n, 0, -1)]


def totals(values, current=CURRENT):
    return dict(zip(months_back(len(values), current), values))


# ============================ preprocessing ============================
class TestSeries:
    def test_is_continuous_complete_months_only_with_gaps_as_zero(self):
        data = {date(2026, 3, 1): 100.0, date(2026, 6, 1): 200.0, date(2026, 12, 1): 50.0}
        s = build_monthly_series(data, CURRENT)
        assert str(s.index[0]) == "2026-03" and str(s.index[-1]) == "2026-12" and len(s) == 10
        assert s.loc[pd.Period("2026-04")] == 0.0 and s.loc[pd.Period("2026-06")] == 200.0
        assert months_with_data(s) == 3

    def test_the_current_partial_month_and_later_months_never_enter(self):
        data = {**totals([10, 20, 30]), date(2027, 1, 1): 99999.0, date(2027, 2, 1): 88888.0}
        s = build_monthly_series(data, CURRENT)
        assert list(s.to_numpy()) == [10, 20, 30] and str(s.index[-1]) == "2026-12"

    def test_ignores_months_without_positive_spending(self):
        s = build_monthly_series({date(2026, 10, 1): 0.0, date(2026, 11, 1): -5.0, date(2026, 12, 1): 40.0}, CURRENT)
        assert list(s.to_numpy()) == [40.0]

    def test_empty_input(self):
        s = build_monthly_series({}, CURRENT)
        assert len(s) == 0 and months_with_data(s) == 0 and months_since_last_data(s) is None

    def test_keeps_only_the_most_recent_three_years(self):
        s = build_monthly_series(totals(list(range(1, 51))), CURRENT)
        assert len(s) == MAX_HISTORY_MONTHS and s.iloc[-1] == 50

    def test_how_stale_the_data_is(self):
        assert months_since_last_data(build_monthly_series(totals([5] * 6), CURRENT)) == 0
        assert months_since_last_data(build_monthly_series({date(2026, 10, 1): 5.0, date(2026, 6, 1): 5.0}, CURRENT)) == 2


# ============================ when NOT to predict ============================
class TestNoForecast:
    def test_five_months_is_not_enough(self):
        r = forecast(totals([100, 120, 90, 110, 105]), CURRENT)
        assert r == {"status": "insufficient_data", "reason": "not_enough_history", "months_available": 5, "months_required": MIN_MONTHS}

    def test_six_months_is_enough(self):
        assert forecast(totals([100, 120, 90, 110, 105, 115]), CURRENT)["status"] == "ok"

    def test_zero_spending_months_do_not_count_towards_the_minimum(self):
        five_of_eleven = {date(2026, m, 1): 100.0 for m in (2, 4, 6, 8, 10)}       # spans 9 months, only 5 have data
        assert forecast(five_of_eleven, CURRENT)["months_available"] == 5
        six_of_eleven = {date(2026, m, 1): 100.0 + m for m in (1, 3, 5, 7, 9, 11)}
        r = forecast(six_of_eleven, CURRENT)
        assert r["status"] == "ok" and r["months_with_data"] == 6 and r["gap_months"] == r["months_used"] - 6 > 0

    def test_no_history_at_all(self):
        assert forecast({}, CURRENT)["months_available"] == 0

    @pytest.mark.parametrize("months_ago_last,status", [(1, "ok"), (2, "ok"), (3, "ok"), (4, "insufficient_data"), (9, "insufficient_data")])
    def test_stale_history_is_refused(self, months_ago_last, status):
        end = months_back(months_ago_last)[0]                                        # the last month that has data
        data = totals([100 + i for i in range(8)], current=date((end.year * 12 + end.month) // 12, (end.year * 12 + end.month) % 12 + 1, 1))
        r = forecast(data, CURRENT)
        assert r["status"] == status
        if status == "insufficient_data":
            assert r["reason"] == "inactive"

    def test_the_minimum_can_be_raised(self):
        assert forecast(totals([100] * 8), CURRENT, min_months=12)["status"] == "insufficient_data"


# ============================ the forecast itself ============================
class TestForecast:
    def test_a_flat_series_is_forecast_flat_with_no_error(self):
        r = forecast(totals([500.0] * 8), CURRENT)
        assert r["predicted"] == 500.0 and r["typical_error"] == 0.0 and r["metrics"]["improvement_percent"] is None

    def test_a_perfect_trend_is_extended_and_beats_the_naive_baseline(self):
        r = forecast(totals([2000 + 60 * i for i in range(12)]), CURRENT)
        assert r["model"]["name"] == "linear_trend" and r["predicted"] == 2000 + 60 * 12
        assert r["typical_error"] == 0.0 and r["metrics"]["baseline_mae"] == 60.0 and r["metrics"]["improvement_percent"] == 100.0

    def test_the_target_is_the_month_being_lived_in(self):
        assert forecast(totals([100] * 6), CURRENT)["target_month"] == "2027-01"
        assert forecast(totals([100] * 6, date(2027, 7, 1)), date(2027, 7, 1))["target_month"] == "2027-07"
        assert forecast(totals([100] * 6, date(2027, 1, 1)), date(2027, 1, 1))["trained_to"] == "2026-12"

    def test_a_falling_trend_never_predicts_negative_spending(self):
        r = forecast(totals([500, 400, 300, 200, 100, 50, 10]), CURRENT)
        assert r["predicted"] >= 0.0
        assert all(h["predicted"] is None or h["predicted"] >= 0 for h in r["history"])

    def test_the_chosen_model_is_the_one_with_the_lowest_backtest_error(self):
        rng = np.random.default_rng(7)
        for _ in range(20):
            r = forecast(totals(list(np.clip(1500 + rng.normal(0, 300, 14).cumsum() + rng.normal(0, 150, 14), 100, None))), CURRENT)   # spending cannot be negative
            best = min(c["mae"] for c in r["candidates"])
            assert r["metrics"]["mae"] == best == next(c["mae"] for c in r["candidates"] if c["name"] == r["model"]["name"])

    def test_on_a_tie_the_simplest_model_wins(self):
        r = forecast(totals([300.0] * 10), CURRENT)         # every model is exactly right
        assert r["model"]["name"] == CANDIDATES[0].name

    def test_the_multi_feature_regression_only_joins_with_enough_history(self):
        names = lambda n: [c["name"] for c in forecast(totals([100 + i for i in range(n)]), CURRENT)["candidates"]]
        assert "ridge_lags" not in names(8) and "ridge_lags" in names(9) and "linear_trend" in names(8)
        assert [f.name for f in candidates_for(8)] == ["last_month", "moving_average_3", "linear_trend"]

    def test_is_deterministic(self):
        data = totals([1800, 2100, 1950, 2300, 2050, 2200, 2400, 2250, 2600, 2500])
        assert forecast(data, CURRENT) == forecast(data, CURRENT)

    def test_output_is_well_formed_and_finite(self):
        r = forecast(totals([1800, 2100, 1950, 2300, 2050, 2200, 2400, 2250, 2600, 2500, 2700]), CURRENT)
        assert len(r["history"]) == r["months_used"] == 11
        backtested = [h for h in r["history"] if h["predicted"] is not None]
        assert len(backtested) == r["metrics"]["backtest_months"] and r["history"][-1]["predicted"] is not None
        assert all(h["predicted"] is None for h in r["history"][: -len(backtested)])          # the early months were only training data
        numbers = [r["predicted"], r["typical_error"], r["metrics"]["mae"], r["metrics"]["rmse"], *[h["actual"] for h in r["history"]]]
        assert all(math.isfinite(n) for n in numbers)

    def test_extreme_magnitudes_are_fine(self):
        for scale in (1e-2, 1.0, 1e9):
            r = forecast(totals([scale * v for v in (3, 4, 3.5, 5, 4.5, 6, 5.5)]), CURRENT)
            assert r["status"] == "ok" and math.isfinite(r["predicted"])


# ============================ evaluation integrity ============================
class TestEvaluation:
    def test_a_prediction_never_sees_its_own_month_or_the_future(self):
        y = np.array([1800, 2100, 1950, 2300, 2050, 2200, 2400, 2250, 2600, 2500, 2700], dtype=float)
        forecasters = candidates_for(len(y))
        start, base = walk_forward(y, forecasters)
        for k in range(start, len(y)):
            tampered = y.copy()
            tampered[k:] = 999_999.0                                        # rewrite month k and everything after it
            _, changed = walk_forward(tampered, forecasters)
            for name in base:
                # predictions for months up to and including k used only months before k, so they cannot have moved
                assert np.array_equal(base[name][: k - start + 1], changed[name][: k - start + 1]), (name, k)

    def test_every_month_from_the_start_is_backtested_exactly_once(self):
        y = np.arange(100.0, 112.0)
        start, preds = walk_forward(y, candidates_for(len(y)))
        assert all(len(p) == len(y) - start for p in preds.values())

    def test_error_metrics_on_known_numbers(self):
        m = error_metrics(np.array([100.0, 200.0]), np.array([110.0, 180.0]))
        assert m["mae"] == 15.0 and m["rmse"] == pytest.approx(math.sqrt((100 + 400) / 2)) and m["mape"] == pytest.approx((10 + 10) / 2)

    def test_mape_skips_months_with_no_spending_and_is_none_when_all_are_zero(self):
        assert error_metrics(np.array([0.0, 100.0]), np.array([5.0, 90.0]))["mape"] == pytest.approx(10.0)
        assert error_metrics(np.array([0.0, 0.0]), np.array([5.0, 5.0]))["mape"] is None

    def test_a_perfect_model_scores_zero(self):
        assert error_metrics(np.array([1.0, 2.0]), np.array([1.0, 2.0])) == {"mae": 0.0, "rmse": 0.0, "mape": 0.0}
