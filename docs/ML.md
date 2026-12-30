# Expense prediction: model card

| | |
|---|---|
| **What it answers** | "Roughly how much am I likely to spend in total this month?" |
| **Output** | One amount, its typical error, and how the method did on the user's own past months |
| **Code** | `backend/ml/` (no Django in it), connected by `backend/apps/analytics/prediction.py` |
| **Endpoint** | `GET /api/v1/analytics/prediction/` |
| **Decision record** | ADR-3 (the 6-month minimum) and ADR-18 in `DESIGN_DECISIONS.md` |

It is an estimate to plan with. It is not financial advice, and it is not a promise.

## Data
- The user's own **expense** transactions, added up per calendar month by one database query.
- The month in progress is left out. Half a month of spending looks like a sudden drop and would teach the wrong thing. "This month" follows the user's profile timezone.
- Months without expenses between the first and the last complete month count as 0. The API reports how many (`gap_months`).
- At most the last 36 months are used.

## When it refuses
The endpoint always answers 200. With too little to go on, it returns `status: "insufficient_data"` and no number:

| `reason` | Meaning |
|---|---|
| `not_enough_history` | Fewer than 6 months contain expenses |
| `inactive` | The last 3 complete months are all empty, so the history is out of date |

## Candidates
| Name | Method | Takes part when |
|---|---|---|
| `last_month` | Repeats the last month. This is the **baseline** | always |
| `moving_average_3` | Mean of the last three months | always |
| `linear_trend` | Straight line through all months, extended by one | always |
| `ridge_lags` | Ridge regression on position in time, previous month and three-month average | 9 or more months |

They are deliberately simple. With 6 to 36 data points, a more flexible model would memorise noise.

## How one is chosen
A **walk-forward backtest**: each past month is forecast using only the months before it, then compared with what was really spent. All candidates are scored on the same months. The lowest mean absolute error (MAE) wins, and on a tie the simpler method wins. The winner is then fitted on the full history. Estimates never go below 0.

A test rewrites "the future" and checks that no earlier prediction moves, which proves there is no leakage.

## Metrics in the response
- `mae` (also `typical_error`): the average miss, in money. `range` is the estimate plus and minus this amount.
- `rmse`: like MAE, but large misses weigh more.
- `mape`: the average miss as a percentage. Months without spending are skipped. Can be `null`.
- `baseline_mae`, `improvement_percent`: the comparison with repeating last month. `null` when the baseline made no error.

On the demo account (`seed_demo`, 11 complete months, seeded in December 2026):

| Candidate | MAE |
|---|---|
| Same as last month (baseline) | 227.54 |
| **Recent average (chosen)** | **141.01** |
| Spending trend | 166.84 |
| Trend and recent months | 194.23 |

The demo data is generated, so this shows that the pipeline works. It says nothing about accuracy for real people.

## Limits
- **Very little data.** At the 6-month minimum, only 2 months can be tested. The page says so when fewer than 4 were.
- **The error is somewhat optimistic.** The winner is picked and scored on the same months. There is too little data for a separate test set.
- **The range is not a confidence interval.** It is the average miss, so misses larger than it are normal.
- **No seasonality.** Yearly bills and holidays are not modelled.
- **One-off costs and changes of plan are invisible.** Future recurring payments are not used either.
- A user's first month is often incomplete, which can pull the early history down.

## Privacy
The forecast is calculated when requested, from that user's rows only. No model is stored, nothing is trained across users, and no data leaves the server.

## Adding a method
1. In `ml/models.py`, write a function that takes the past months (oldest first) and returns the next one.
2. Register it in `CANDIDATES`, after the simpler ones. Set `min_history` (months it needs to predict) and `min_series` (history length at which it may compete).
3. Run `pytest tests/test_ml.py`. The backtest, the selection, the API and the page pick it up by themselves.
