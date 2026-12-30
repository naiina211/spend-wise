"""The candidate forecasters. Each takes the monthly history (a 1-D array, oldest first) and returns its
estimate for the NEXT month. They are deliberately simple: with 6 to 36 data points, anything cleverer
would memorise noise. To add a model, write a function and register it in CANDIDATES."""
from dataclasses import dataclass
from typing import Callable

import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression, Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from .config import RIDGE_ALPHA, RIDGE_MIN_MONTHS


def last_month(y: np.ndarray) -> float:
    return float(y[-1])


def moving_average_3(y: np.ndarray) -> float:
    return float(y[-3:].mean())


def linear_trend(y: np.ndarray) -> float:
    """Straight line through the history (month number -> spending), extended one month."""
    months = np.arange(len(y)).reshape(-1, 1)
    model = LinearRegression().fit(months, y)
    return float(model.predict([[len(y)]])[0])


def ridge_lags(y: np.ndarray) -> float:
    """Regularised regression on three features per month: its position in time, last month's spending, and the
    average of the previous three months. Features are standardised first so the penalty treats them evenly."""
    frame = pd.DataFrame({"y": y})
    frame["t"] = np.arange(len(y))
    frame["lag1"] = frame["y"].shift(1)
    frame["roll3"] = frame["y"].shift(1).rolling(3, min_periods=1).mean()
    train = frame.dropna()                                   # the first month has no previous month to learn from
    model = make_pipeline(StandardScaler(), Ridge(alpha=RIDGE_ALPHA)).fit(train[["t", "lag1", "roll3"]], train["y"])
    upcoming = pd.DataFrame({"t": [len(y)], "lag1": [y[-1]], "roll3": [y[-3:].mean()]})
    return float(model.predict(upcoming)[0])


@dataclass(frozen=True)
class Forecaster:
    name: str
    label: str            # shown to users
    description: str      # shown to users
    min_history: int      # months needed before it can make a prediction
    min_series: int       # length of the whole series at which it is worth trying
    predict_next: Callable[[np.ndarray], float]


# Order matters: on a tie the earlier (simpler) model wins.
CANDIDATES = [
    Forecaster("last_month", "Same as last month", "Assumes next month will look like last month.", 1, 0, last_month),
    Forecaster("moving_average_3", "Recent average", "Averages your last three months.", 3, 0, moving_average_3),
    Forecaster("linear_trend", "Spending trend", "Follows the overall direction of your monthly spending.", 3, 0, linear_trend),
    Forecaster("ridge_lags", "Trend and recent months", "Combines the overall direction with how much you spent in the last few months.", 5, RIDGE_MIN_MONTHS, ridge_lags),
]
BASELINE = "last_month"


def candidates_for(series_length: int) -> list[Forecaster]:
    return [c for c in CANDIDATES if series_length >= c.min_series]
