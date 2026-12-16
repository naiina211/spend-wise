"""Rule-based spending insights. Every message is derived from the user's real numbers; a rule that has
no data to stand on simply produces nothing (we never invent insights)."""
from decimal import Decimal

from common.money import ZERO, pct_change, percent

SEVERITY_ORDER = {"danger": 0, "warning": 1, "info": 2, "positive": 3}
DISCRETIONARY = ("Entertainment", "Shopping", "Travel")
MIN_CHANGE_PERCENT = 10          # ignore category swings smaller than this...
MIN_CHANGE_SHARE_OF_SPEND = 2    # ...or smaller than this % of last month's total spending (noise filter)
SAVINGS_TARGET = 20              # common rule of thumb (save 20% of income)
DISCRETIONARY_SHARE = 15         # flag a discretionary category above this % of spending


def _g(value: float) -> str:
    return f"{value:g}"


def _fmt(ctx, amount: Decimal) -> str:
    return f"{ctx['currency']} {abs(amount):,.2f}"


def _insight(rule, key, severity, message, **data):
    return {"id": f"{rule}:{key}", "type": rule, "severity": severity, "message": message, "data": data}


def _budget_insights(ctx):
    out, budget = [], ctx["budget"]
    overall = budget["overall"]
    if overall and overall["percent_used"] >= 50:
        pct = overall["percent_used"]
        if overall["status"] == "exceeded":
            out.append(_insight("budget", "overall", "danger",
                                f"You've exceeded your monthly budget by {_fmt(ctx, Decimal(overall['remaining']))}.",
                                percent_used=pct))
        else:
            sev = "warning" if overall["status"] == "warning" else "info"
            out.append(_insight("budget", "overall", sev, f"You have spent {_g(pct)}% of your monthly budget.",
                                percent_used=pct))
    for row in budget["categories"]:
        name = row["category"]["name"]
        if row["status"] == "exceeded":
            out.append(_insight("budget", f"cat{row['category']['id']}", "danger",
                                f"You've exceeded your {name} budget by {_fmt(ctx, Decimal(row['remaining']))}.",
                                category=name, percent_used=row["percent_used"]))
        elif row["status"] == "warning":
            out.append(_insight("budget", f"cat{row['category']['id']}", "warning",
                                f"You have used {_g(row['percent_used'])}% of your {name} budget.",
                                category=name, percent_used=row["percent_used"]))
    return out


def _change_insights(ctx):
    prev_total = ctx["prev_expenses"]
    if not prev_total:
        return []
    prev = {c["category"]["id"]: c for c in ctx["prev_categories"]}
    cur = {c["category"]["id"]: c for c in ctx["categories"]}
    ups, downs = [], []
    for cid, p in prev.items():
        c_total = cur[cid]["total"] if cid in cur else ZERO
        change = pct_change(c_total, p["total"])
        diff = c_total - p["total"]
        if change is None or abs(change) < MIN_CHANGE_PERCENT or abs(diff) * 100 < prev_total * MIN_CHANGE_SHARE_OF_SPEND:
            continue
        (ups if diff > 0 else downs).append((abs(diff), p["category"]["name"], change))
    out = []
    for _, name, change in sorted(ups, reverse=True)[:2]:
        out.append(_insight("category_change", name, "warning",
                            f"Your {name} expenses increased by {_g(change)}% compared to last month.",
                            category=name, change_percent=change))
    for _, name, change in sorted(downs, reverse=True)[:1]:
        out.append(_insight("category_change", name, "positive",
                            f"Your {name} expenses decreased by {_g(abs(change))}% compared to last month.",
                            category=name, change_percent=change))
    return out


def _top_category_insight(ctx):
    if not ctx["expenses"] or not ctx["categories"]:
        return []
    top = ctx["categories"][0]
    share = percent(top["total"], ctx["expenses"])
    name = top["category"]["name"]
    return [_insight("top_category", name, "info",
                     f"{name} is your highest spending category ({_g(round(share))}% of this month's expenses).",
                     category=name, share_percent=share)]


def _savings_insights(ctx):
    income, expenses = ctx["income"], ctx["expenses"]
    if not income:
        return []
    rate = percent(income - expenses, income)
    if rate < 0:
        return [_insight("savings", "rate", "warning",
                         f"You've spent more than you earned this month (spending is {_g(round(-rate + 100))}% of income).",
                         savings_percent=rate)]
    if rate >= SAVINGS_TARGET:
        return [_insight("savings", "rate", "positive",
                         f"You've saved {_g(round(rate))}% of your income this month.", savings_percent=rate)]
    return [_insight("savings", "rate", "info",
                     f"You've saved {_g(round(rate))}% of your income this month. A common rule of thumb is {SAVINGS_TARGET}%.",
                     savings_percent=rate)]


def _discretionary_insight(ctx):
    expenses, income = ctx["expenses"], ctx["income"]
    if not expenses:
        return []
    rate = percent(income - expenses, income) if income else None
    if rate is not None and rate >= SAVINGS_TARGET:
        return []  # already saving enough; no need to nag
    candidates = [c for c in ctx["categories"] if c["category"]["name"] in DISCRETIONARY]
    if not candidates:
        return []
    top = candidates[0]  # categories are sorted by total, largest first
    share = percent(top["total"], expenses)
    if share < DISCRETIONARY_SHARE:
        return []
    name = top["category"]["name"]
    return [_insight("reduce_spending", name, "info",
                     f"You could save more by reducing {name.lower()} expenses ({_g(round(share))}% of your spending this month).",
                     category=name, share_percent=share)]


def build_insights(ctx: dict, limit: int | None = None) -> list[dict]:
    insights = (_budget_insights(ctx) + _change_insights(ctx) + _savings_insights(ctx)
                + _discretionary_insight(ctx) + _top_category_insight(ctx))
    insights.sort(key=lambda i: SEVERITY_ORDER[i["severity"]])  # stable: keeps rule order within a severity
    return insights[:limit] if limit else insights
