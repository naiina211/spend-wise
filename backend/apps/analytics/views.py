import csv
import io

from django.http import HttpResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.budgets.serializers import parse_month
from apps.budgets.services import current_month
from apps.transactions.csv_export import safe_cell
from apps.transactions.models import Transaction
from apps.transactions.serializers import TransactionSerializer
from common.money import ZERO, money, pct_change, percent
from common.timeutils import add_months, user_today

from . import services
from .insights import build_insights
from .prediction import build_prediction
from .serializers import CategoryBreakdownParams, DateRangeSerializer

RANGE_PARAMS = [OpenApiParameter("date_from", OpenApiTypes.DATE), OpenApiParameter("date_to", OpenApiTypes.DATE)]
MONTH_PARAM = OpenApiParameter("month", str, description="YYYY-MM (defaults to the current month in the user's timezone)")


def _range(request, default_fn, serializer_class=DateRangeSerializer):
    params = serializer_class(data=request.query_params)
    params.is_valid(raise_exception=True)
    default_start, default_end = default_fn(request.user)
    data = params.validated_data
    end = data.get("date_to") or (default_end if "date_from" not in data else user_today(request.user))
    start = data.get("date_from") or (default_start if "date_to" not in data else add_months(end, -5))
    if start > end:  # e.g. only date_from given and it is in the future
        end = start
    return start, end, data


def _month(request):
    raw = request.query_params.get("month")
    return parse_month(raw) if raw else current_month(request.user)


def _range_info(start, end):
    return {"date_from": start.isoformat(), "date_to": end.isoformat()}


def _change(block):
    return {"current": money(block["current"]), "previous": money(block["previous"]),
            "change_percent": block["change_percent"]}


@extend_schema(parameters=[MONTH_PARAM], responses=OpenApiTypes.OBJECT)
class DashboardSummaryView(APIView):
    """Everything the dashboard needs for one month, in a single call."""

    def get(self, request):
        month = _month(request)
        ctx = services.month_context(request.user, month)
        income, expenses = ctx["income"], ctx["expenses"]
        budget = ctx["budget"]
        recent = Transaction.objects.filter(user=request.user).select_related("category")[:5]
        return Response({
            "month": month.strftime("%Y-%m"),
            "currency": ctx["currency"],
            "income": money(income),
            "expenses": money(expenses),
            "balance": money(income - expenses),
            "savings_percent": services.savings_percent(income, expenses),
            "budget": {
                "overall": budget["overall"],
                "categories_at_risk": sum(1 for c in budget["categories"] if c["status"] == "warning"),
                "categories_exceeded": sum(1 for c in budget["categories"] if c["status"] == "exceeded"),
            },
            "comparison": {
                "previous_month": ctx["previous_month"].strftime("%Y-%m"),
                "income": _change(services.change_block(income, ctx["prev_income"])),
                "expenses": _change(services.change_block(expenses, ctx["prev_expenses"])),
            },
            "top_categories": [{"category": c["category"], "total": money(c["total"]),
                                "percent": percent(c["total"], expenses)} for c in ctx["categories"][:5]],
            "recent_transactions": TransactionSerializer(recent, many=True, context={"request": request}).data,
            "insights": build_insights(ctx, limit=3),
        })


@extend_schema(parameters=[MONTH_PARAM, OpenApiParameter("limit", int)], responses=OpenApiTypes.OBJECT)
class InsightsView(APIView):
    def get(self, request):
        month = _month(request)
        limit = request.query_params.get("limit")
        limit = int(limit) if limit and limit.isdigit() and int(limit) > 0 else None
        ctx = services.month_context(request.user, month)
        return Response({"month": month.strftime("%Y-%m"), "results": build_insights(ctx, limit=limit)})


@extend_schema(parameters=RANGE_PARAMS, responses=OpenApiTypes.OBJECT)
class IncomeVsExpenseView(APIView):
    """Monthly income, expenses and savings over a date range (default: last 6 months)."""

    def get(self, request):
        start, end, _ = _range(request, services.default_month_range)
        series = services.monthly_series(request.user, start, end)
        return Response({**_range_info(start, end), "results": [
            {"month": r["month"].strftime("%Y-%m"), "income": money(r["income"]), "expenses": money(r["expenses"]),
             "savings": money(r["savings"])} for r in series]})


@extend_schema(parameters=RANGE_PARAMS + [OpenApiParameter("type", str, enum=["expense", "income"]), OpenApiParameter("limit", int)],
               responses=OpenApiTypes.OBJECT)
class CategoryBreakdownView(APIView):
    """Spending (or income) by category over a range. `limit` returns only the top N: that is the
    'top spending categories' view."""

    def get(self, request):
        start, end, params = _range(request, services.default_month_range, CategoryBreakdownParams)
        rows = services.category_totals(request.user, start, end, params["type"])
        grand_total = sum((r["total"] for r in rows), ZERO)
        if "limit" in params:
            rows = rows[: params["limit"]]
        return Response({**_range_info(start, end), "type": params["type"], "total": money(grand_total), "results": [
            {"category": r["category"], "total": money(r["total"]), "count": r["count"],
             "percent": percent(r["total"], grand_total)} for r in rows]})


@extend_schema(parameters=RANGE_PARAMS, responses=OpenApiTypes.OBJECT)
class WeeklyTrendView(APIView):
    """Weekly income and spending (weeks start on Monday). Default: last 8 weeks."""

    def get(self, request):
        start, end, _ = _range(request, services.default_week_range)
        series = services.weekly_series(request.user, start, end)
        return Response({**_range_info(start, end), "results": [
            {"week_start": r["week_start"].isoformat(), "income": money(r["income"]), "expenses": money(r["expenses"])}
            for r in series]})


@extend_schema(parameters=RANGE_PARAMS, responses=OpenApiTypes.OBJECT)
class MonthlyComparisonView(APIView):
    """Spending per month with the change versus the previous month."""

    def get(self, request):
        start, end, _ = _range(request, services.default_month_range)
        series = services.monthly_series(request.user, start, end)
        results, previous = [], None
        for r in series:
            results.append({
                "month": r["month"].strftime("%Y-%m"), "expenses": money(r["expenses"]),
                "change_amount": money(r["expenses"] - previous) if previous is not None else None,
                "change_percent": pct_change(r["expenses"], previous) if previous is not None else None,
            })
            previous = r["expenses"]
        return Response({**_range_info(start, end), "results": results})


@extend_schema(parameters=RANGE_PARAMS, responses=OpenApiTypes.OBJECT)
class SavingsTrendView(APIView):
    """Monthly savings (income minus expenses), savings rate and the running total."""

    def get(self, request):
        start, end, _ = _range(request, services.default_month_range)
        results, running = [], ZERO
        for r in services.monthly_series(request.user, start, end):
            running += r["savings"]
            results.append({"month": r["month"].strftime("%Y-%m"), "income": money(r["income"]),
                            "expenses": money(r["expenses"]), "savings": money(r["savings"]),
                            "savings_percent": services.savings_percent(r["income"], r["expenses"]),
                            "cumulative_savings": money(running)})
        return Response({**_range_info(start, end), "results": results})


@extend_schema(parameters=RANGE_PARAMS, responses={(200, "text/csv"): bytes})
class ReportExportView(APIView):
    """A CSV financial report: monthly summary plus spending by category for the range."""

    def get(self, request):
        start, end, _ = _range(request, services.default_month_range)
        out = io.StringIO()
        w = csv.writer(out)
        w.writerow(["SpendWise financial report", f"{start.isoformat()} to {end.isoformat()}"])
        w.writerow([])
        w.writerow(["Monthly summary"])
        w.writerow(["Month", "Income", "Expenses", "Savings", "Savings %"])
        for r in services.monthly_series(request.user, start, end):
            pct = services.savings_percent(r["income"], r["expenses"])
            w.writerow([r["month"].strftime("%Y-%m"), money(r["income"]), money(r["expenses"]), money(r["savings"]),
                        "" if pct is None else pct])
        w.writerow([])
        w.writerow(["Spending by category"])
        w.writerow(["Category", "Total", "Transactions", "Share %"])
        rows = services.category_totals(request.user, start, end, "expense")
        grand_total = sum((r["total"] for r in rows), ZERO)
        for r in rows:
            w.writerow([safe_cell(r["category"]["name"]), money(r["total"]), r["count"], percent(r["total"], grand_total)])
        response = HttpResponse(out.getvalue(), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="spendwise-report-{start.isoformat()}-to-{end.isoformat()}.csv"'
        return response


@extend_schema(responses=OpenApiTypes.OBJECT)
class PredictionView(APIView):
    """Expected spending for the current month, with how well the method did on past months (a backtest).

    Always HTTP 200. `status` is "ok", or "insufficient_data" with a reason, how many months the user has and
    how many are needed: no forecast is ever made from too little or out-of-date history.
    """

    def get(self, request):
        return Response(build_prediction(request.user))
