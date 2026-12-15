from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import action
from rest_framework.response import Response

from common.viewsets import UserScopedViewSet

from . import services
from .models import Budget
from .serializers import BudgetSerializer, parse_month

MONTH_PARAM = OpenApiParameter("month", str, description="YYYY-MM (defaults to the current month in the user's timezone)")


class BudgetViewSet(UserScopedViewSet):
    serializer_class = BudgetSerializer
    queryset = Budget.objects.select_related("category")
    ordering_fields = ["month", "amount"]

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list" and (month := self.request.query_params.get("month")):
            qs = qs.filter(month=parse_month(month))
        return qs

    def perform_create(self, serializer):
        budget = serializer.save(user=self.request.user)
        services.safe(services.evaluate_budget, budget)  # may already be over the limit

    def perform_update(self, serializer):
        budget = serializer.save()
        services.safe(services.evaluate_budget, budget)

    @extend_schema(parameters=[MONTH_PARAM])
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Planned vs actual for a month: overall budget plus one row per category budget."""
        raw = request.query_params.get("month")
        month = parse_month(raw) if raw else services.current_month(request.user)
        return Response(services.budget_summary(request.user, month))
