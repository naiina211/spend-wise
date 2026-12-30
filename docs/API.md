# API overview

Interactive documentation with every field: `/api/docs/` on a running server.

**Rules for every endpoint.** Money is a string with 2 decimals. Long lists are paginated as `{count, next, previous, results}`. You only ever see your own data; another user's object is a 404. Errors look like `{"error": {"code", "message", "details"}}`. "Today" and "this month" follow the timezone in your profile. `GET /api/v1/health/` is public.

## Auth API
`POST /api/v1/auth/register|login|refresh|logout`, `GET /api/v1/auth/csrf`, `GET|PATCH /api/v1/auth/me`, `POST /api/v1/auth/change-password`.
Access token goes in the `Authorization: Bearer` header; the refresh token is an HttpOnly cookie. Try it in Swagger (`/api/docs/`).

## Categories and transactions API
- `GET/POST /api/v1/categories/` (`?type=`), `PATCH/DELETE /api/v1/categories/{id}/` (`DELETE ...?reassign_to=<id>` when in use)
- `GET/POST /api/v1/transactions/`, `GET/PATCH/DELETE /api/v1/transactions/{id}/`
- List params: `search`, `type`, `category`, `payment_method`, `date_from`, `date_to`, `min_amount`, `max_amount`, `ordering` (`date`, `amount`, `created_at`, prefix `-` to reverse), `page`, `page_size`
- `GET /api/v1/transactions/export/` streams a CSV and accepts the same filters

## Budgets and notifications API
- `GET/POST /api/v1/budgets/` (`?month=YYYY-MM`), `PATCH/DELETE /api/v1/budgets/{id}/` (only the amount can change)
- `GET /api/v1/budgets/summary/?month=YYYY-MM`: planned vs actual, overall plus per category, with `ok | warning | exceeded` status
- `GET /api/v1/notifications/` (`?is_read=`, `?type=`), `POST .../{id}/read/`, `POST .../read-all/`, `GET .../unread-count/`
- Alerts at 80% and 100% of a budget are created automatically when expenses are saved, once per budget per month.

## Dashboard and analytics API
- `GET /api/v1/dashboard/summary/?month=YYYY-MM`: income, expenses, balance, savings %, budget utilisation, month-over-month comparison, top categories, recent transactions, top insights
- `GET /api/v1/insights/` (`?month=`, `?limit=`)
- `GET /api/v1/analytics/` + `income-vs-expense | category-breakdown | weekly-trend | monthly-comparison | savings-trend` (all take `date_from`, `date_to`; `category-breakdown` also takes `type`, `limit`)
- `GET /api/v1/analytics/report/export/`: CSV financial report

## Expense prediction
`GET /api/v1/analytics/prediction/` estimates the current month's total spending from the user's completed months, and reports how the method did on past months.
Four simple methods compete in a walk-forward backtest. With fewer than 6 months of expenses, or outdated history, it explains why there is no forecast. Details and limits: [`docs/ML.md`](ML.md).

## Recurring transactions API
- `GET/POST /api/v1/recurring/` (`?is_active=`, `?type=`, `?frequency=`, `?search=`), `GET/PATCH/DELETE /api/v1/recurring/{id}/`
- `POST /api/v1/recurring/{id}/pause/` and `.../resume/`
- Frequencies: daily, weekly, monthly, yearly. Rules starting today or in the past create their transactions immediately.
- `python manage.py generate_recurring` creates everything that is due. Run it daily from cron; it is safe to run repeatedly.

## Savings goals API
- `GET/POST /api/v1/goals/` (`?status=active|completed|overdue`), `GET/PATCH/DELETE /api/v1/goals/{id}/`, `GET /api/v1/goals/summary/`
- `GET/POST /api/v1/goals/{id}/contributions/`, `DELETE /api/v1/goals/{id}/contributions/{contribution_id}/`
- Each goal reports `saved_amount`, `remaining_amount`, `percent_complete`, `status`, `days_left`, `required_monthly` and `on_track`, all derived from its contributions.
