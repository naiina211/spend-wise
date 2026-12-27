# SpendWise

Smart personal finance management: Django REST + PostgreSQL + React.
**Status: Phase 8 complete (all frontend pages).** The backend is feature-complete except ML prediction. See `docs/DESIGN_DECISIONS.md` for architecture decisions.

## Quick start
```bash
cp .env.example .env                       # then set DJANGO_SECRET_KEY and POSTGRES_PASSWORD (and the same password in DATABASE_URL)
python3 -c "import secrets; print(secrets.token_urlsafe(50))"   # use this for DJANGO_SECRET_KEY
make up                                    # builds and starts db + backend
curl http://localhost:8000/api/v1/health/  # {"status":"ok","database":"up"}
```
Swagger UI: http://localhost:8000/api/docs/

Create an admin user: `docker compose exec backend python manage.py createsuperuser`

## Auth API (Phase 1)
`POST /api/v1/auth/register|login|refresh|logout`, `GET /api/v1/auth/csrf`, `GET|PATCH /api/v1/auth/me`, `POST /api/v1/auth/change-password`.
Access token goes in the `Authorization: Bearer` header; the refresh token is an HttpOnly cookie. Try it in Swagger (`/api/docs/`).

## Categories and transactions API (Phase 2)
- `GET/POST /api/v1/categories/` (`?type=`), `PATCH/DELETE /api/v1/categories/{id}/` (`DELETE ...?reassign_to=<id>` when in use)
- `GET/POST /api/v1/transactions/`, `GET/PATCH/DELETE /api/v1/transactions/{id}/`
- List params: `search`, `type`, `category`, `payment_method`, `date_from`, `date_to`, `min_amount`, `max_amount`, `ordering` (`date`, `amount`, `created_at`, prefix `-` to reverse), `page`, `page_size`
- `GET /api/v1/transactions/export/` streams a CSV and accepts the same filters

## Budgets and notifications API (Phase 3)
- `GET/POST /api/v1/budgets/` (`?month=YYYY-MM`), `PATCH/DELETE /api/v1/budgets/{id}/` (only the amount can change)
- `GET /api/v1/budgets/summary/?month=YYYY-MM`: planned vs actual, overall plus per category, with `ok | warning | exceeded` status
- `GET /api/v1/notifications/` (`?is_read=`, `?type=`), `POST .../{id}/read/`, `POST .../read-all/`, `GET .../unread-count/`
- Alerts at 80% and 100% of a budget are created automatically when expenses are saved, once per budget per month.

## Dashboard and analytics API (Phase 4)
- `GET /api/v1/dashboard/summary/?month=YYYY-MM`: income, expenses, balance, savings %, budget utilisation, month-over-month comparison, top categories, recent transactions, top insights
- `GET /api/v1/insights/` (`?month=`, `?limit=`)
- `GET /api/v1/analytics/` + `income-vs-expense | category-breakdown | weekly-trend | monthly-comparison | savings-trend` (all take `date_from`, `date_to`; `category-breakdown` also takes `type`, `limit`)
- `GET /api/v1/analytics/report/export/`: CSV financial report

## Recurring transactions API (Phase 5)
- `GET/POST /api/v1/recurring/` (`?is_active=`, `?type=`, `?frequency=`, `?search=`), `GET/PATCH/DELETE /api/v1/recurring/{id}/`
- `POST /api/v1/recurring/{id}/pause/` and `.../resume/`
- Frequencies: daily, weekly, monthly, yearly. Rules starting today or in the past create their transactions immediately.
- `python manage.py generate_recurring` creates everything that is due. Run it daily from cron; it is safe to run repeatedly.

## Savings goals API (Phase 6)
- `GET/POST /api/v1/goals/` (`?status=active|completed|overdue`), `GET/PATCH/DELETE /api/v1/goals/{id}/`, `GET /api/v1/goals/summary/`
- `GET/POST /api/v1/goals/{id}/contributions/`, `DELETE /api/v1/goals/{id}/contributions/{contribution_id}/`
- Each goal reports `saved_amount`, `remaining_amount`, `percent_complete`, `status`, `days_left`, `required_monthly` and `on_track`, all derived from its contributions.

## Demo data
```bash
docker compose exec backend python manage.py seed_demo          # demo@spendwise.app / DemoPass123!
docker compose exec backend python manage.py seed_demo --reset  # regenerate
docker compose exec backend python manage.py send_monthly_summaries
```
`seed_demo` creates 12 months of realistic transactions and budgets (development only; refuses to run when `DEBUG` is off).

## Frontend (Phase 7)
React 19 + Vite + Tailwind CSS 4 in `frontend/`. Needs Node.js 20 or newer.
```bash
docker compose up -d            # the API, on http://localhost:8000
cd frontend
npm install
npm run dev                     # the app, on http://localhost:5173
```
Sign in with the demo account (`docker compose exec backend python manage.py seed_demo`): `demo@spendwise.app` / `DemoPass123!`.
The dev server forwards `/api` to Django, so the browser sees one origin (no CORS; the refresh cookie works as designed).
Frontend tests and a production build: `npm test`, `npm run build`.

## Tests
```bash
make test
```

## Layout
```
backend/config/    settings (base/dev/prod), urls
backend/common/    error envelope, pagination, user-scoped viewset, health check
backend/apps/      accounts (custom User); other apps are added phase by phase
```

## Roadmap
Phase 0 foundation ✅ · 1 auth ✅ · 2 transactions ✅ · 3 budgets/notifications ✅ · 4 dashboard/analytics ✅ · 5 recurring ✅ · 6 goals ✅ · 7 frontend foundation ✅ · 8 frontend pages (8a transactions ✅, 8b budgets + notifications ✅, 8c analytics ✅, 8d goals + recurring ✅, 8e settings ✅) · 9 ML prediction · 10 deploy · 9 ML · 10 deploy
