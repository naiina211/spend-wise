# SpendWise

Smart personal finance management: Django REST + PostgreSQL + React.
**Status: Phase 3 complete (budgets and notifications).** See `docs/DESIGN_DECISIONS.md` for architecture decisions.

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
Phase 0 foundation ✅ · 1 auth ✅ · 2 transactions ✅ · 3 budgets/notifications ✅ · 4 dashboard/analytics · 5 recurring · 6 goals · 7-8 frontend · 9 ML · 10 deploy
