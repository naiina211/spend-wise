# SpendWise: Design Decisions and Trade-offs

Each record states the decision, the reasoning, and what we gave up.

## ADR-1: Recurring transactions: management command now, Celery-ready later
**Decision.** All logic lives in `apps/recurring/services.py` as a plain function,
`generate_due_transactions(as_of: date) -> Result`. Today `manage.py generate_recurring`
calls it from cron. Later, a Celery task is a 3-line wrapper that calls the same function.

**Idempotency (three layers).**
1. DB constraint: `UNIQUE(recurring_source, date)` on `Transaction`. Duplicates are impossible, even under races.
2. Generation runs per rule inside `transaction.atomic()` with `select_for_update(skip_locked=True)`, so two workers never process the same rule.
3. `next_due_date` advances in the same transaction as the insert. Missed days are caught up in a loop.

**Trade-off.** Cron has no retries or visibility. Accepted for now; Celery adds that later without touching business logic.

## ADR-2: Auth tokens: in-memory access token, HttpOnly refresh cookie
**Decision.**
- Access token (10 min) is returned in the JSON body and held in JS memory only. It is sent as `Authorization: Bearer`.
- Refresh token (7 days, rotating, blacklisted after use) is set as an `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth/` cookie. JS cannot read it.
- On page load the SPA calls `/auth/refresh` to restore the session. Axios interceptor refreshes on 401 and retries once, de-duplicating concurrent refreshes.
- **CSRF:** the refresh and logout endpoints are cookie-authenticated, so they require a CSRF token (Django's double-submit cookie + `X-CSRFToken` header). Bearer-authenticated endpoints are not CSRF-prone.
- **Same-origin deployment:** Nginx serves the SPA and proxies `/api`, so there is no CORS and SameSite can stay strict. In dev, Vite proxies `/api`.
- Reuse of a rotated (blacklisted) refresh token is rejected.

**Trade-off.** A page refresh costs one extra request. Worth it: XSS can no longer steal a long-lived token.
**Phase 0 status.** Settings (`ROTATE_REFRESH_TOKENS`, blacklist app, secure cookie flags) are in place; the views arrive in Phase 1.

## ADR-3: ML threshold: at least 6 months of expense history
`ml/predict.py` returns `{"status": "insufficient_data", "months_available": n, "months_required": 6}` unless there are 6 distinct calendar months with expense data (the current partial month is excluded). The UI shows that message plus a progress indicator. No prediction is ever fabricated.
**Trade-off.** New users see no prediction for 6 months. Predictions on less data would be noise.

## ADR-4: Deployment: EC2 + Docker Compose, portable to ECS Fargate + RDS
**Decision.** Production Compose: `nginx` (TLS, static SPA, `/api` proxy), `backend` (gunicorn), `db` (Postgres, named volume). TLS via Let's Encrypt (certbot).

**Portability rules we follow from day one:**
- 12-factor config: everything via env vars; `DATABASE_URL` means swapping to RDS is a one-line change.
- Stateless backend container; no local file writes. Static files and uploads can move to S3 later.
- `/api/v1/health/` is the health check ALB or ECS will use.
- Migrations are an explicit deploy step, not run at container start.
- Same Docker image in dev, CI and prod (different build targets only).
- Secrets: `.env` on EC2 with 600 permissions now; AWS Secrets Manager or SSM Parameter Store later, injected as the same env vars.

**Trade-off.** Single host means no HA and manual deploys. Fine for a portfolio project, and migration cost is low.

## ADR-5: Other foundations
| Decision | Reason |
|---|---|
| Custom `User` (email login) created in Phase 0 | Swapping `AUTH_USER_MODEL` after the first migration is very painful. |
| Settings split `base / dev / prod`; `SECRET_KEY` has no default | App refuses to start unsafely configured. Prod requires `ALLOWED_HOSTS` and `CSRF_TRUSTED_ORIGINS`. |
| Uniform error envelope `{error:{code,message,details}}` | Frontend handles one shape. |
| `UserScopedViewSet` base class | Isolation is the default; forgetting to filter is hard. Cross-user access returns 404, not 403. |
| `Decimal` money, computed (not stored) aggregates | No float errors, no drift. |
| Anonymous throttling at 60/min (login/register get stricter scopes in Phase 1) | Basic brute-force protection. |
| DB not published to host in Compose | Reduces attack surface. |
| Prod image runs as non-root, migrations not auto-run | Safer, and safe with multiple replicas. |

## ADR-6: Phase 1 auth implementation notes
**Endpoints** (`/api/v1/auth/`): `register`, `login`, `refresh`, `logout`, `csrf`, `me` (GET/PATCH), `change-password`.

**Session flow for the SPA (Phase 7).**
1. Page load: `POST /refresh/` (browser sends the HttpOnly cookie). If it answers 403 (no CSRF cookie yet), call `GET /csrf/` and retry once. 401 means "show the login page".
2. Login/register: the body returns `{access, user}`; the refresh token arrives only as a cookie.
3. API calls: `Authorization: Bearer <access>`. On 401, refresh once, retry once; concurrent 401s share one refresh call.

**Security properties (each one has a test).**
| Property | How |
|---|---|
| Refresh token unreadable by JS | `HttpOnly`, never present in a JSON body |
| Stolen/replayed refresh token | Rotated on every use; old one blacklisted; replay returns 401 |
| CSRF on cookie endpoints | `refresh` and `logout` enforce Django's double-submit token |
| Account enumeration at login | Same 401 and message for unknown email and wrong password |
| Brute force | Per-IP throttles: login 10/min, register 5/min, password change 5/min |
| Password change | Revokes every other device's refresh tokens; current device gets fresh tokens |
| Data isolation | `/me/` only returns `request.user`; there is no user ID in the URL |
| Email handling | Lowercased and unique case-insensitively |

**Known trade-offs.**
- Login is not CSRF-protected (it has no existing session to hijack). Standard practice, and the throttle limits abuse.
- Registration reveals whether an email is taken. Accepted for usability; the throttle limits harvesting.
- Throttle counters use the per-process cache, so with 3 gunicorn workers the effective limit is up to 3x. Moving the cache to Redis fixes this and fits the planned Celery/Redis step.
- In production set `NUM_PROXIES = 1` (done in `prod.py`) so limits use the real client IP behind Nginx.
- Avatar upload is deferred: it needs object storage (S3), which conflicts with the stateless-container rule until we decide on it.

## ADR-7: Phase 2 categories and transactions
| Decision | Reason |
|---|---|
| System categories are 16 shared rows (`user = NULL`), seeded by an idempotent data migration | No per-signup copying; they are read-only (403 on edit/delete) |
| Category names unique case-insensitively, per user, via DB constraints on `Lower(name)`; the API also rejects clashes with system names | Friendly errors plus a DB-level guarantee |
| `Category.type` is immutable after creation | `Transaction.type` copies it (no join for aggregates), so changing it would corrupt data |
| Deleting a category in use returns **409**; `?reassign_to=<id>` moves its transactions (same type, atomic) then deletes | Users never silently lose data (`on_delete=PROTECT`) |
| Another user's category ID is reported as "Invalid category" and filtering by it returns nothing | The API never confirms whether someone else's IDs exist |
| Money fields are `Decimal`; the API returns amounts as **strings** (`"250.50"`) | Avoids float rounding in JSON. The frontend must format them, not `parseFloat` blindly |
| DB `CHECK (amount > 0)` plus serializer validation | Defence in depth |
| List queries use `select_related("category")`; a test asserts the query count stays constant | No N+1 queries |
| CSV export streams rows and prefixes cells starting with `= + - @` with `'` | Memory-safe for large exports; blocks spreadsheet formula injection |
| `recurring_source` and its `UNIQUE(recurring_source, date)` are added in Phase 5 | Avoids a dangling FK to an app that doesn't exist yet |

## ADR-8: Phase 3 budgets and notifications
| Decision | Reason |
|---|---|
| One `Budget` row per (user, category, month); `category = NULL` is the overall budget; month always stored as the 1st | Simple model; two partial unique constraints because NULLs are distinct in a plain unique constraint |
| Spending is computed from transactions in one grouped query, never stored | Cannot drift when transactions are edited or deleted; the summary costs 2-3 queries however many budgets exist (tested) |
| Overall budget measures **all** expenses, independent of category budgets | Matches how people think about a monthly limit |
| Status uses exact Decimal comparison: `>= 80%` warning, `>= 100%` exceeded | No float rounding at the boundaries (tested at 79.99, 80.00, 100.00) |
| `percent_used` is rounded half-up to 1 decimal | Python's default (banker's rounding) turned 46.05 into 46.0; users expect 46.1 |
| Only the amount of a budget can be changed | A different category or month is a different budget |
| Alerts are created by a `post_save` signal in the `budgets` app | The `transactions` app never needs to know budgets exist |
| Alert failures are caught and logged | A notification problem must never fail the user's transaction |
| `Notification.dedupe_key` + a DB unique constraint (`budget:<id>:warning` / `:exceeded`) | "Fires once per budget per month" is a database guarantee, not just application logic |
| Creating or changing a budget also checks it against current spending | Setting a limit below what is already spent alerts immediately |
| "Current month" uses the user's profile timezone | A user in India is in tomorrow while UTC is still today |
| Money in the summary is a 2-decimal string | Consistent with the rest of the API; DRF would otherwise turn Decimals into floats |

**Known edge cases (accepted).**
- Jumping from under 80% to over 100% in one step sends only the "exceeded" alert. If spending later drops under 100% and rises again, no second "exceeded" is sent, but a "warning" may appear once.
- Moving transactions between categories with the bulk reassign-on-delete flow does not re-check budgets (it bypasses `post_save`).
- Raising a budget after an alert does not "re-arm" it for that month.

## ADR-9: Phase 4 dashboard, analytics and insights
| Decision | Reason |
|---|---|
| `analytics` is a read-only app with no models | Every number is aggregated from `Transaction` rows, so dashboard, charts and exports can never disagree with the transaction list |
| Monthly and weekly series use one grouped query with conditional sums (`Sum(..., filter=Q(type=...))`) and fill empty months/weeks with zeros in Python | Charts need continuous x-axes; one query instead of one per period |
| Date ranges are inclusive; the first and last month only count dates inside the range | `date_from=2026-03-10` really means from the 10th. Ranges over 5 years are rejected (protects the database) |
| Defaults: last 6 months (monthly charts), last 8 weeks (weekly) | Sensible first view without parameters |
| Weeks start on Monday (ISO) | Consistent across Postgres and the API |
| `savings_percent` is `null` when income is 0, and negative when overspending | 0% or an error would be misleading |
| `change_percent` is `null` when there is no baseline | "+Infinity%" is not information |
| Percentages are rounded half-up to 1 decimal; money is always a 2-decimal string (`common/money.py`) | One formatting rule for the whole API |
| "Top spending categories" is `category-breakdown?limit=N`; percentages stay relative to the full total | One endpoint, no duplicated logic |
| Dashboard returns everything in one call (about 14 queries, tested) | One request per page load instead of eight |
| Insights are rule-based and each rule needs real data to fire | No invented insights. Rules: budget usage, category change vs last month, highest category, savings rate, discretionary spending |
| Noise filters: a category change is reported only if it is at least 10% and at least 2% of last month's total spending | A category going from 10 to 20 is not news |
| "Reduce spending" advice only targets Entertainment, Shopping and Travel, and only when the user is saving less than 20% | Never tells someone to cut rent, and doesn't nag people who are already saving well |
| The 20% savings target is described as "a common rule of thumb" | It is a convention, not a fact about the user |
| `current month` and `today` come from the user's profile timezone (`common/timeutils.py`) | Same fix as budgets, now shared |
| CSV report has two sections (monthly summary, spending by category) and neutralises formula injection | Same protection as the transaction export |
| `seed_demo` is deterministic (fixed seed), uses `bulk_create`, and refuses to run with `DEBUG=False` unless `--force` | Reproducible screenshots and tests; no accidental demo data in production |
| `send_monthly_summaries` creates one notification per user per month (`dedupe_key = monthly_summary:YYYY-MM`) | Safe to run from cron more than once |

**Cron for the monthly summary** (add on the EC2 host later, see Phase 10): `0 6 1 * * cd /opt/spendwise && docker compose exec -T backend python manage.py send_monthly_summaries`

**Known limits.**
- Insights compare a partial current month with a full previous month early in the month, so "decreased" messages are common in the first days. A "same period last month" comparison is a possible later refinement.
- `analytics/prediction/`: see ADR-18.

## ADR-10: Phase 5 recurring transactions
**Idempotency, in layers** (each one is tested; the first two with real parallel workers on Postgres):
1. `UNIQUE(recurring_source, date)` on `Transaction`: the database makes a duplicate impossible.
2. Each rule is processed in its own transaction under `SELECT ... FOR UPDATE SKIP LOCKED`, locking only the rule's row (`of=("self",)`): two workers never process the same rule.
3. The rule's progress (`occurrences_generated`, `next_due_date`) is saved in the same transaction as the inserts: a crash rolls both back and the next run retries.
4. Occurrences are created with `get_or_create`, so an occurrence that already exists is skipped, never an error.

| Decision | Reason |
|---|---|
| The schedule is `start_date` + `occurrences_generated`; the n-th date is always computed from the original start date | No drift: a monthly rule starting Jan 31 gives Feb 28, **Mar 31**, Apr 30, not Mar 28. Leap-day yearly rules return to Feb 29 |
| `next_due_date` is a stored copy, indexed with `is_active` | The daily job finds due rules with an index, not a scan |
| One failing rule never stops the others; the command exits non-zero if any failed | Cron/monitoring notices, nobody else's rent is skipped |
| Each user's own "today" (profile timezone) decides what is due; `--as-of` overrides for everyone | A user in UTC+14 is not a day late |
| Rules starting today or earlier generate immediately on creation (and when resumed) | Users do not wait for tonight's cron to see their rule work |
| Start date must be within the last year or next 10 years | Prevents accidental mass back-fill |
| Catch-up creates every missed occurrence but sends **one** summary notification per run | No notification spam |
| **Pause skips**: occurrences due while paused are not back-filled on resume | Matches what "paused" means; avoids a surprise burst of old transactions |
| `type`, `frequency` and `start_date` are immutable; amount, description, category, notes, payment method and end date are editable | Changing the schedule's identity would invalidate its history. Delete and recreate instead |
| End date is inclusive; a finished rule becomes `completed` (not resumable, 409) | Clear lifecycle: `active`, `paused`, `completed` |
| Deleting a rule keeps its generated transactions (`SET_NULL`) | History belongs to the user |
| Deleting a generated transaction does not bring it back | Progress already moved past that date |
| `recurring_source` is read-only in the API | Clients cannot forge or fake a rule's transactions |
| Generated expenses go through the normal save path, so budget alerts fire | A recurring rent can trigger the 80% warning |

**Operations.** Cron on the EC2 host (Phase 10 sets this up):
`5 0 * * * cd /opt/spendwise && docker compose exec -T backend python manage.py generate_recurring`
Run it more often if you like; it is idempotent. Monthly summaries: see ADR-9.

**Moving to Celery later** needs no change to the engine, only a wrapper:
```python
@shared_task
def generate_recurring():
    return dataclasses.asdict(generate_due_transactions())
```
scheduled with Celery Beat. The row lock and unique constraint already make concurrent workers safe.

**Not included (by choice):** a lazy "generate on login" check (cron plus immediate generation on create/resume covers it), and dry-run mode.

## ADR-11: Phase 6 savings goals
| Decision | Reason |
|---|---|
| No stored `saved` or `status`: saved is `SUM(contributions)`, status is computed | They can never disagree with the contributions. The list loads the saved amount for every goal in the same single query (tested: constant query count) |
| Status rule lives in one pure function, `goal_metrics()`: `completed` once saved >= target, `overdue` if the date passes first, else `active` | One rule, used by the list, the filter, the summary and the tests |
| `percent_complete` is rounded **down** and capped at 100 | 999.99 of 1000 must not read "100%" while the goal is still active |
| Over-saving is allowed; `saved_amount` stays honest, percent is capped, `remaining` is never negative | People round up; blocking it would be annoying |
| `required_monthly` = remaining / months left (days / 30.4375), with a minimum of one month | "How much per month do I need?" without absurd numbers close to the deadline |
| `on_track` compares saved with the straight line from the goal's creation date (in the user's timezone) to its target date | A defined, explainable rule, not a guess. It is `null` for completed, overdue and open-ended goals |
| Target date is optional; when given it cannot be in the past (an unchanged past date does not block other edits) | Open-ended goals are common; a new goal already overdue makes no sense |
| Goal names are unique per user, case-insensitively (DB constraint on `Lower(name)`) | Prevents confusing duplicates |
| Contributions cannot be dated in the future; backdated ones are allowed | Logging savings you already made is a real use. Future-dated "savings" are not savings yet |
| No edit endpoint for contributions; delete (which returns the updated goal) and re-add | Fewer states to get wrong; mistakes are easy to undo |
| A "goal reached" notification is sent once per goal (dedupe key `goal:<id>:completed`), also when lowering the target completes it | Undoing and redoing a contribution never celebrates twice. A notification failure never fails the contribution |
| Contribution POST returns `{contribution, goal}` | The UI updates the progress ring without a second request |
| Another user's goal, contribution or a mismatched goal/contribution pair is always a 404 | Same isolation rule as everywhere else |

**Not included (by choice).** Withdrawals (delete the contribution instead), linking contributions to transactions or accounts, and per-goal currencies. These are possible extensions, not needed for the requirements.

## ADR-12: Phase 7 frontend foundation
**Stack:** React 19, Vite 8, Tailwind CSS 4, React Router 7, Axios, Lucide, Recharts (installed for Phase 8). Plain JavaScript, as specified. Versions are locked by `package-lock.json`; CI installs with `npm ci`.

| Decision | Reason |
|---|---|
| The dev server proxies `/api` to Django (`changeOrigin: false`); Nginx does the same in production | One origin: no CORS, and the SameSite refresh cookie works. Django's CSRF check compares `Origin` with `Host`, so the proxy must not rewrite `Host` |
| The access token lives only in a module variable (`api/tokenStore.js`) | Never in localStorage, cookies or React state, so XSS cannot read a stored token. A test asserts this |
| On page load the app calls `/auth/refresh/` (HttpOnly cookie) then `/auth/me/` | This is how a reload keeps you signed in without storing a token |
| Refresh is **single-flight**: any number of simultaneous 401s share one refresh request | Refresh tokens rotate, so a second parallel refresh would be rejected and sign the user out (tested, and the test fails if this is removed) |
| A 401 triggers exactly one refresh and one replay; login/register/refresh/logout never trigger it | No retry loops, no refreshing because a password was wrong |
| CSRF: the refresh/logout calls send `X-CSRFToken` from the cookie; if there is no cookie, `/auth/csrf/` is fetched first; a 403 fetches a new one and retries once | Matches the backend's double-submit design (ADR-2) |
| A dead session returns the user to sign-in with an explanation ("Your session expired") | Never a silent bounce |
| Every failure becomes an `ApiError` with plain-language text; 5xx details are never shown; throttling and network errors have friendly wording | One error model for every form and page |
| Money is formatted from the API's strings and never added or compared as JS numbers | The backend does the arithmetic (ADR-7/8); no float errors in the UI |
| Data loading is a small `useFetch` hook (stale data stays visible while reloading, late responses are ignored) | The spec's stack has no data library, and the needs so far are simple. We can add one later if pages demand it |
| Pages are lazy-loaded chunks | Charts (Phase 8) will not slow down sign-in. Main bundle is about 113 kB gzipped |
| `localStorage` is used only for UI preferences (theme, sidebar state), wrapped in try/catch | Not sensitive; degrades gracefully in private mode |
| `ProtectedRoute` remembers where you were going and returns you there after sign-in | Deep links survive the login |

**Design system.** Inter (self-hosted via `@fontsource-variable/inter`, no CDN), slate neutrals, one indigo accent, semantic green/amber/rose, tabular figures for money. Every surface and text colour is a CSS variable with a light and a dark value (`index.css`), so components never hard-code colours and dark mode works everywhere. Cards use a 12px radius, controls 8px, with hairline borders and a very light shadow. Copy is sentence case, buttons name their action ("Create account"), and errors say what to do. Accessibility baseline: visible focus rings, skip link, labelled form fields with `aria-invalid`/`aria-describedby`, `aria-current` on navigation, colour never the only signal, reduced-motion respected, keyboard-operable menus (Escape closes).

**Pages in this phase:** sign in, register, the app shell (collapsible sidebar, mobile drawer, top bar with theme switch, unread badge and account menu), and a dashboard connected to the real API (KPIs, budget utilisation, insights, empty/loading/error states). The other six sections are honest stand-ins that say what they will do; Phase 8 replaces them.

**Known limits.**
- Two browser tabs refreshing at the very same instant can race on the rotating refresh cookie, and one tab may be signed out. A cross-tab lock (BroadcastChannel) is a possible later fix.
- Rendering could not be checked visually in the build environment (no browser available). Behaviour is covered by 47 automated tests and an end-to-end run against the real backend through the dev proxy; **please look at the pages in a browser and report anything that looks off.**
- The frontend is not containerised yet: Docker/Nginx arrive in Phase 10.

## ADR-13: Phase 8a transactions page and shared building blocks
| Decision | Reason |
|---|---|
| Filters, sort and page live in the address bar (`?type=expense&page=2`); invalid values fall back to defaults | A filtered view can be bookmarked or shared, the back button works, and junk in a URL never reaches the API |
| Any filter change returns to page 1; paging keeps the filters | Page 3 of one result set means nothing in another (tested) |
| Search is debounced (300 ms); the box updates instantly, the list reloads when typing pauses | No request per keystroke, no laggy typing. Syncing from the URL cannot overwrite what is being typed |
| Choosing "Expenses" while an income category is selected clears the category | That combination can never match anything |
| One `<table>` markup that reflows into stacked cards on phones (CSS only) | No duplicated DOM, so screen readers never read a row twice. Sort headers announce `aria-sort` |
| A page that no longer exists (404) falls back to page 1; deleting the last row of a later page steps back one page | Never strand the user on an empty page |
| Amounts are typed as text, checked with `validateAmount`, and sent **as the same string** (never a JS number) | Decimal exactness end to end. Comma decimals get an explanation instead of silent misreading |
| The date defaults to today in the **user's profile timezone**, not the browser's | Matches how the backend decides "this month" |
| Add/edit dialog is mounted only while open | Every opening starts from fresh state; no stale values |
| Delete always asks first, shows what will be deleted, and focuses the safe "Cancel" button | Deletion cannot be undone |
| The `Modal` traps Tab, closes on Escape or a click outside, locks page scroll, and returns focus to what opened it | Standard dialog accessibility. Used by every later page |
| Categories are loaded once after sign-in (`CategoriesProvider`) and shared | Every page with a category picker reuses them; navigating does not refetch |
| CSV export sends the current filters (not the page), downloads through a Blob so the Bearer token is used | A plain link cannot send the Authorization header |
| Toasts confirm saves and report failures (errors stay longer, announced to screen readers) | Feedback for actions whose result is not otherwise visible |

Backend wording fix found while testing against the real API: "An expense category cannot be used for an income transaction."

**Known limits.** The page shows 20 rows per page (the API default; there is no page-size control yet), and there is no min/max amount filter in the UI (the API supports `min_amount`/`max_amount`). Creating a custom category from inside the transaction form arrives with the Settings page.

## ADR-14: Phase 8b budgets and notifications pages
| Decision | Reason |
|---|---|
| The viewed month is in the address (`?month=2026-03`); no month means the current month **in the user's timezone**; nonsense falls back to it | Shareable and back-button friendly, and consistent with how the backend decides "this month" |
| Adding a budget always uses the month being viewed | Browsing February and adding a budget must not silently create one for March (tested) |
| The Add dialog only offers categories without a budget that month, and "overall" only if none exists; the button disables when nothing is left | The duplicate error cannot happen through the UI. The server still enforces it |
| Editing changes only the amount | A different category or month is a different budget (matches the API) |
| Status colours and labels come from one shared map (`utils/budget.js`) used by the dashboard and this page | The same budget can never look "on track" in one place and "over budget" in another |
| The bar stops at 100% but the text keeps going ("111.1% used", "$50.00 over the limit") | A full bar plus words tells the whole story; colour is never the only signal |
| The planned-vs-spent chart is a lazy chunk (about 118 kB gzipped, from Recharts), shown only when category budgets exist, with a text description and the same figures listed above it | Sign-in and other pages never download it; chart readers are not the only way to get the numbers |
| Chart numbers are only used to draw bars; tooltips show the API's exact strings | Money is never computed as a float |
| Saving a transaction or budget tells the sidebar badge to refresh immediately (`utils/events.js`) | Those actions can create alerts; the user should see the badge change without waiting for the minute-long poll |
| "Mark as read" is optimistic: it shows instantly, and if the server refuses it is put back with a message | Feels immediate without lying about the result |
| In the Unread view, an item disappears once read | That is what the filter means |
| "View" links go to the right place (`/budgets?month=` from the alert's own month) and mark the alert read, but only if it was unread | No wasted writes; alerts about February open February |
| Notifications are grouped by the user's own calendar day (Today, Yesterday, then dates) | A late-evening alert in India is not "yesterday" because UTC says so (unit-tested) |
| Notification icons and colours come from the type; unread items carry a dot **and** screen-reader text "(unread)" | Not colour alone |

Backend wording fixed after testing against the real API: duplicate budgets now say "A budget for Food already exists for March 2026." / "An overall budget already exists for March 2026."

**Known limits.** There is no way to copy last month's budgets forward yet; the chart shows category budgets only (the overall budget is the card above it); notification history has no delete.

## ADR-15: Phase 8c analytics page
| Decision | Reason |
|---|---|
| The period lives in the address (`?range=3m`, or `?range=custom&from=..&to=..`); presets are 3 months, 6 months (default), 12 months and this year, plus custom | Shareable, back-button friendly; junk falls back to the default |
| A preset sends **explicit dates** (first day of the month N-1 months back, through today in the user's timezone) | The page always knows, and shows, exactly what period it displays. Checked against the real API: 3 / 6 / 12 monthly rows |
| Custom periods are validated in the page (both dates real, start <= end, at most 1830 days) and only valid ones reach the API | The limits match the server's exactly (verified at 1830 accepted / 1831 rejected); no request is wasted on a guaranteed 400 |
| Each chart card loads, fails and retries **independently**; a failing endpoint never blanks the page (tested) | Six requests per period; one slow or broken one must not hide the rest |
| Headline totals are summed in **whole cents (BigInt)**, not floats; the savings rate rounds half away from zero like the backend | The KPI can never disagree with the savings table (the first version truncated and showed 32.2% where the table said 32.3%) |
| Every chart has a "Show data as a table" alternative, a text description for assistive tech, and the key facts also exist as text (category list, month-over-month table, totals) | No information lives only inside a picture; colour is never the only signal |
| "Spending by category" is a donut **plus** a list; "Month over month" is a table with direction and size, not another bar chart | Both answer their question better as text, and avoid repeating the income/spending chart |
| Colours: green for income and saved, indigo for spending, rose for overspent months | Same meaning on every card |
| Insights shown are for the month the period ends in | Insights are monthly rules on the server; ending a period in March should explain March |
| First and last months count only the days inside the period (stated on the page) | The backend counts exactly the chosen dates; the page says so instead of letting a partial month look like a drop |
| All charts share one lazy module (about 18 kB gzipped) on top of the charting library chunk | Downloaded once, only when Analytics or Budgets is opened |
| The insights panel is now a shared component used by the dashboard and this page | One wording and look for the same facts |
| `Export report` downloads the CSV for the period on screen, via a Blob so the access token is sent | Same approach as the transaction export |

**Not on this page (by design):** the expense-prediction card. It needs the ML module (Phase 9) and will be added there; a stand-in would show nothing real.

**Known limits.** Sparse data produces sparse charts (a donut with one category, a single weekly point). There is no comparison against the same period last year.

## Addendum (after Phase 8c): dates must not depend on the machine's timezone
A test failed on a machine whose timezone is far ahead of UTC (+14 h). The cause was a real inconsistency, not just a fragile test: `timeAgo` printed dates older than a week in the **browser's** timezone, while the day headings used the user's **profile** timezone, so a late-evening alert could be filed under one date and stamped with another.
- `timeAgo(iso, now, timeZone)` now formats in the profile timezone (the notification tooltip does too).
- Its test passes explicit timezones instead of relying on the machine's.
- CI now runs the whole frontend suite under `Pacific/Kiritimati` (UTC+14) and `Pacific/Pago_Pago` (UTC-11) as well as the default, and a local sweep of 17 timezones passes.

## ADR-16: Phase 8d savings goals and recurring payments pages
**Savings goals**
| Decision | Reason |
|---|---|
| One card per goal: a progress ring (percent rounded **down**), saved of target, what is left, the deadline, and the monthly amount needed | The ring and the number say the same thing; 99.9% can never read as 100% (unit-tested) |
| Status comes from the server (`completed`, `overdue`, `active`) and the pace flag: Reached, Overdue, On track, Behind schedule or No deadline | One rule, defined once in the backend, shown in words as well as colour |
| Adding a contribution updates the card **at once** from the server's response (`{contribution, goal}`), then re-syncs the list and the totals | Feels instant; the server stays the source of truth |
| Reaching a goal shows a congratulation and refreshes the unread badge (the server creates a "goal reached" alert) | The user sees the reward and the alert without waiting |
| Contribution dates cannot be in the future (page and server both enforce it); the date defaults to today in the user's timezone | Matches the backend rule; "today" means the user's today |
| Removing a contribution is confirmed **inline** (a "Remove this?" row), not with a second dialog on top of the history dialog | Stacked dialogs fight over focus; this stays simple and keyboard-friendly |
| Editing an overdue goal does not complain about its unchanged past date | The server allows it; the page must not be stricter and trap people |
| The summary (saved across all goals, counts, overall bar) is computed by the server; the page only adds the percentage using exact cent maths | Same figure everywhere |

**Recurring payments**
| Decision | Reason |
|---|---|
| A list of rows (what, how often, next due in words such as "in 5 days", amount, status), not another table | Each rule is a small story, and rows wrap cleanly on phones |
| "Paused or ended" is one filter value (`is_active=false`) | The API treats both as inactive; the row badge tells them apart |
| An **ended** payment offers no Pause/Resume; a refused resume shows the server's reason | The page never invites an action that cannot work, and never hides why one failed |
| Type, frequency and start date are shown but not editable, with an explanation; edits send only the fields that can change | Matches the API (they would rewrite history); verified against the real server |
| Adding one that starts today or earlier says "the payments already due were added to your transactions" | The server generates them immediately, and the user should not be surprised to find transactions appear |
| Resuming and adding refresh the unread badge | Either can add a payment and trigger budget alerts at once |
| Deleting explains that transactions already created stay | That is what the backend does (tested end to end) |

**Test hygiene found along the way.** A sign-in redirect test used a still-placeholder page as its target, so it broke every time a page became real. It now targets a real page. And a fake server that did not remember changes made a correct "update then re-sync" look broken; the fakes now behave like the real server.

**Known limits.** The goal cards have no drag-to-reorder or manual ordering (they follow the server's order: soonest deadline first). Recurring payments cannot be edited from the transactions list that they created. Settings is the last page still to come.

## ADR-17: Phase 8e settings page
The page has three sections, chosen by `?tab=` (Profile by default; an unknown value falls back to it): **Profile**, **Password** and **Categories**.

| Decision | Reason |
|---|---|
| Profile saves name, currency and timezone together; "Save changes" stays disabled until something differs | No accidental empty saves; after saving, the whole app uses the new values immediately (the signed-in user is updated, not just the form) |
| Email is shown, not editable | It is the sign-in identity; the API does not change it |
| The currency note says it does **not convert** recorded amounts | Changing the label of money is not the same as converting it; users must not assume otherwise |
| Timezones are grouped by region, always include the user's current value, and offer "Use this device's timezone" only when it differs | A 400-entry list is unusable flat; one click is the common case |
| **Old timezone names are translated** (`Asia/Calcutta` becomes `Asia/Kolkata`, and 17 more) | Found by a failing test: browsers still list 18 old names that the server refuses. An Indian user's own device reported `Asia/Calcutta`, so picking it or clicking "Use this device's timezone" would have failed. Every target was checked against the server's zone database |
| The backend now pins the `tzdata` package | Debian/Ubuntu ship legacy names separately; without the package some are rejected and, worse, `current_month` would silently fall back to UTC. A backend test fails if the package is removed (verified) |
| Password change: current + new + confirm, checked in the page first; the new access token replaces the old one at once | This device stays signed in. The accurate promise is "other devices are signed out within 10 minutes": their refresh tokens are revoked at once, but a short-lived access token can still work until it expires (observed on the real API), so the wording says so |
| Categories: defaults are listed and badged but offer no edit or delete; custom ones can be added, renamed, recoloured and deleted; type is fixed after creation | Matches the API rules (defaults are read-only, type is immutable because transactions depend on it) |
| Colours come from a named palette of radio swatches (plus "Current colour" if one was set elsewhere) | Keyboard and screen-reader friendly; free hex input invites invalid values. Icons are not user-selectable yet (the app shows colour dots) |
| **Deleting a category is two steps**: confirm; if the server answers 409 `category_in_use`, show how many transactions and recurring payments use it and ask where to move them; "Move and delete" stays disabled until a same-type target is chosen | Nothing is ever lost or misfiled silently. The counts come from the server's 409 (`error.details`), so there is no pre-check race |
| After any category change the shared category list reloads | Every picker in the app updates |

**Backend fixes found while building this page**
- Deleting a category used by a **recurring payment** returned an unhandled **500** when moving its transactions (the rule still pointed at it, and the database refused the delete). The server now moves recurring payments along with transactions, and a category used only by a recurring payment is protected like any other. The 409 carries `{"transactions": n, "recurring": m}`. Regression tests fail on the old code (verified).
- Error responses can now carry machine-readable facts (`error.details`) from the exception (`exc.extra`); other errors keep `details: null`.
- Wording: "An expense category named 'Food' already exists."

**Known limits.** Categories cannot be reordered or given icons. The password page cannot list or end individual sessions. Budgets set for a deleted category are deleted with it, which the dialog says.

## ADR-18: Phase 9 expense prediction
`docs/ML.md` is the full model card.

| Decision | Reason |
|---|---|
| The forecaster (`backend/ml/`) contains no Django | It can be tested in milliseconds without a database, and improved on its own |
| Four simple candidates; the user's own backtest picks one | Different people spend differently. With 6 to 36 points, a complex model would memorise noise |
| "Same as last month" always competes and is always reported | If a method cannot beat the obvious guess, the user should be able to see it |
| Calculated per request, nothing stored | Always matches the transactions, no stale models to manage, no data shared between users. 36 months takes about 0.2 s |
| Always HTTP 200, with `status` | "Not enough history" is a normal state for a new user, not an error |
| The current month is predicted, and never learned from | Half a month would look like a fall in spending |
| The page says "estimate" and "give or take about $141", never "will" or "usually within" | The figure is the *average* miss, so larger misses are normal. Promising a range would be wrong |
| An improvement over the baseline is mentioned only when there is one; fewer than 4 tested months adds a warning | No overselling |
| With no forecast, the card shows the reason (and progress towards 6 months) but no chart and no number | Consistent with ADR-3 |
| The card ignores the page's period picker, and says so | The estimate is always for the current month |
| The estimate's bar is pale with a dashed outline, backtest estimates are amber dots | Recorded and estimated amounts can never be confused. The two colours pass a colour-blindness check in both themes |

**First visual review.** The app was opened in a real browser for the first time (every page, desktop and phone, light and dark on desktop). Two layout faults were found and fixed: the edit and delete buttons in the transactions table were stacked, doubling the row height, and budget names were cut short on phones.

**Restored fix.** The timezone fix described in the addendum after ADR-15 (`timeAgo`, the notification tooltip and the CI runs at UTC+14 and UTC-11) had never been committed. It is now in the code, with an explicit test for each side of midnight.

## ADR-19: Phase 10 production deployment
Builds on ADR-4. The how-to is `docs/DEPLOYMENT.md`.

| Decision | Reason |
|---|---|
| `docker-compose.prod.yml` stands alone instead of overriding the development file | An override cannot remove published ports or source mounts safely. One file shows exactly what runs |
| One Nginx image contains the built React app and the configuration | A release is one artefact, and page and API are always on one origin (ADR-2) |
| Only Nginx publishes ports. Django and Postgres share a network without a route to the internet | Neither needs one, so a compromised container cannot call out |
| Nginx starts with a temporary self-signed certificate until Let's Encrypt has issued one | Otherwise Nginx cannot start without a certificate, and the certificate cannot be issued without Nginx |
| Nginx has a health check of its own | Found in testing: with a broken configuration it restarted in a loop while `up --wait` reported success |
| Nginx listens on IPv4 only | Found in testing: an IPv6 listener stops it from starting where IPv6 is switched off. Docker forwards IPv6 visitors anyway |
| `backend` is looked up through Docker's DNS every 10 s | With a fixed address, Nginx answers 502 after each backend redeploy |
| `X-Forwarded-For` is replaced, not appended | A client cannot dodge the login throttle with a made-up address (checked on the running stack) |
| Security headers come only from Nginx; Django's copies are hidden | Each header is sent once, for pages and API alike |
| Strict Content-Security-Policy: scripts only from our own files. The theme script moved from `index.html` to `theme-init.js` | Injected scripts do not run. `/api/docs/` has its own looser policy, because Swagger UI comes from a CDN |
| HSTS for this host only, without `includeSubDomains` or `preload` | Those would force HTTPS on every other subdomain of the domain, and are slow to undo |
| Requests for unknown host names are dropped | Scanners that try the bare IP address get nothing |
| Gunicorn loads the app before forking (`--preload`) and uses one maths thread | pandas and scikit-learn are loaded once and shared, instead of once per worker |
| Migrations and `collectstatic` are steps in `deploy.sh`, after an automatic backup | Never run by several containers at once, and there is always a way back |
| Backups are read back before they count; `restore.sh` first saves the current data | An unreadable backup is worse than none, and a mistaken restore can be undone |
| `generate_recurring` runs hourly, not daily | A single run at 00:05 UTC is up to a day late for users west of Greenwich. It is idempotent (ADR-10) |
| CI builds the production images and runs `deploy.sh` with its smoke test | The deployment itself is tested on every push |
| No automatic deployment from GitHub | It would need SSH open to GitHub's changing addresses, or a paid setup. `scripts/deploy.sh` is one command |

**Known limits.** One server, a few seconds of downtime per deploy, throttle counters per process, no monitoring. `DEPLOYMENT.md` lists the next steps.

---
All planned phases (0 to 10) are complete.
