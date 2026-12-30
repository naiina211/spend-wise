# SpendWise

[![CI](https://github.com/naiina211/spend-wise/actions/workflows/ci.yml/badge.svg)](https://github.com/naiina211/spend-wise/actions/workflows/ci.yml)

A personal finance web app: record income and expenses, set monthly budgets, save towards goals, and see an honest estimate of this month's spending.

![Dashboard](docs/screenshots/dashboard.png)

## Features
- **Transactions**: search, filters, sorting, custom categories, CSV export
- **Budgets**: overall and per category, with alerts at 80% and 100%
- **Recurring payments**: daily to yearly, never created twice, correct at month ends and in every timezone
- **Savings goals**: contributions, monthly amount needed, on track or behind
- **Dashboard and analytics**: trends, category breakdown, rule-based insights, CSV report
- **Spending estimate**: four forecasting methods compete on your own past months, and the page shows how far off the winner usually was
- **Details**: light and dark themes, phone to desktop, keyboard and screen-reader support, 11 currencies

| Analytics (dark) | Budgets on a phone |
|---|---|
| ![Analytics in dark mode](docs/screenshots/analytics-dark.png) | <img src="docs/screenshots/budgets-phone.png" alt="Budgets on a phone" width="280"> |

![Spending estimate](docs/screenshots/estimate.png)

![Transactions](docs/screenshots/transactions.png)

## Tech stack
| Part | Built with |
|---|---|
| Backend | Python 3.12, Django 5, Django REST Framework, SimpleJWT, drf-spectacular |
| Database | PostgreSQL 16 |
| Forecasting | pandas, scikit-learn |
| Frontend | React 19, Vite, Tailwind CSS 4, React Router, Recharts |
| Tests | pytest, Vitest, Testing Library |
| Production | Docker Compose, Nginx, Gunicorn, Let's Encrypt, GitHub Actions |

## Architecture
```mermaid
flowchart LR
    B["Browser<br/>React app"] -->|"HTTPS, one origin"| N
    subgraph server["One server, Docker Compose"]
        N["Nginx<br/>TLS, security headers,<br/>built React app"] -->|"/api, /admin"| D["Django REST<br/>Gunicorn"]
        D --> P[("PostgreSQL 16")]
        D --- M["ml/ package<br/>pandas, scikit-learn"]
        J["cron"] -->|"recurring payments,<br/>summaries, backups"| D
        C["certbot"] -.->|"certificates"| N
    end
    P -.->|"nightly dump"| S["S3 (optional)"]
```

Some choices worth a look, all explained in [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md):
- **Sign-in**: a 10-minute access token kept only in memory, and a rotating refresh token in an HttpOnly cookie with CSRF protection
- **Isolation**: every query is limited to the signed-in user, and someone else's data is a 404
- **Money**: `Decimal` in Python, strings in JSON, whole cents in the browser. Never floating point
- **Recurring payments**: row locks and a database constraint make duplicates impossible, tested with parallel workers
- **Forecasting**: walk-forward backtesting without leakage, and no number at all when there is too little data

## Run it locally
You need Docker and Node.js 20 or newer.
```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(50))"      # use as DJANGO_SECRET_KEY in .env
# Also set POSTGRES_PASSWORD in .env, and the same password in DATABASE_URL (letters and digits only)

docker compose up --build -d                                       # API: http://localhost:8000
docker compose exec backend python manage.py seed_demo             # a year of sample data
cd frontend && npm install && npm run dev                          # app: http://localhost:5173
```
Sign in as `demo@spendwise.app` with `DemoPass123!`. This account is for development: `seed_demo` refuses to run in production unless forced.

| Also useful | |
|---|---|
| API documentation (Swagger) | http://localhost:8000/api/docs/ |
| Create an admin for http://localhost:8000/admin/ | `docker compose exec backend python manage.py createsuperuser` |
| Create due recurring payments now | `docker compose exec backend python manage.py generate_recurring` |
| Start again with fresh sample data | `docker compose exec backend python manage.py seed_demo --reset` |
| Stop everything (data is kept) | `docker compose down` |

## Tests
```bash
docker compose run --rm backend pytest       # 426 tests, on real PostgreSQL
cd frontend && npm test                      # 316 tests
```
On every push, GitHub Actions runs both suites (the frontend also at UTC+14 and UTC−11), builds the production images, deploys them inside CI and checks the running site.

## Deploy
Step by step for AWS EC2, including HTTPS, backups and rollback: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md). After the first setup, a release is `scripts/deploy.sh`.

## Known limits
- The spending estimate needs at least 6 months with expenses, and does not know about yearly bills or one-off costs.
- Currency is a label. Amounts are never converted.
- Production runs on one server, with a few seconds of downtime per release.
- Sign-in throttling is counted per process. An exact limit across processes would need Redis.

## Documentation
| | |
|---|---|
| [`docs/DESIGN_DECISIONS.md`](docs/DESIGN_DECISIONS.md) | Every decision, its reason and its trade-off (ADR-1 to ADR-19) |
| [`docs/API.md`](docs/API.md) | Endpoint overview |
| [`docs/DATA_MODEL.md`](docs/DATA_MODEL.md) | Entity diagram |
| [`docs/ML.md`](docs/ML.md) | Model card for the spending estimate |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Production setup and operations |

## Layout
```
backend/apps/      accounts, transactions, budgets, notifications, analytics, recurring, savings_goals
backend/common/    shared: errors, money, time, user isolation, management commands
backend/ml/        forecasting, without any Django
frontend/src/      api, components, context, hooks, pages, routes, utils
nginx/  scripts/  deploy/    production web server, deploy and backup scripts, cron jobs
```
