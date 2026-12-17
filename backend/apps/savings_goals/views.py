from decimal import Decimal

from django.db.models import DecimalField, F, Q, Sum, Value
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, inline_serializer
from rest_framework import serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from common.money import ZERO, money
from common.timeutils import user_today
from common.viewsets import UserScopedViewSet

from . import services
from .models import SavingsGoal
from .serializers import ContributionSerializer, GoalSerializer

STATUS_PARAM = OpenApiParameter("status", str, enum=["active", "completed", "overdue"])


class GoalViewSet(UserScopedViewSet):
    serializer_class = GoalSerializer
    ordering_fields = ["target_date", "target_amount", "created_at", "name"]
    ordering = ["target_date", "id"]
    queryset = SavingsGoal.objects.annotate(  # saved amount for every goal in the same single query
        saved=Coalesce(Sum("contributions__amount"), Value(Decimal("0")), output_field=DecimalField(max_digits=14, decimal_places=2)))

    def get_queryset(self):
        qs = super().get_queryset()
        wanted = self.request.query_params.get("status")
        if self.action == "list" and wanted:
            today, done = user_today(self.request.user), Q(saved__gte=F("target_amount"))
            if wanted == "completed":
                qs = qs.filter(done)
            elif wanted == "overdue":
                qs = qs.filter(~done, target_date__lt=today)
            elif wanted == "active":
                qs = qs.filter(~done).filter(Q(target_date__isnull=True) | Q(target_date__gte=today))
            else:
                raise ValidationError({"status": "Use one of: active, completed, overdue."})
        return qs

    def perform_update(self, serializer):
        goal = serializer.save()
        services.check_completion(goal)  # lowering the target can complete a goal

    def _fresh(self, goal):
        return self.get_serializer(self.get_queryset().get(pk=goal.pk)).data

    @extend_schema(parameters=[STATUS_PARAM], responses=inline_serializer("GoalsSummary", {
        "total_goals": serializers.IntegerField(), "active": serializers.IntegerField(),
        "completed": serializers.IntegerField(), "overdue": serializers.IntegerField(),
        "total_target": serializers.CharField(), "total_saved": serializers.CharField()}))
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Headline numbers for the goals page."""
        today = user_today(request.user)
        counts = {"active": 0, "completed": 0, "overdue": 0}
        total_target = total_saved = ZERO
        for goal in super().get_queryset():  # one query; the status rule lives in services.goal_metrics only
            m = services.goal_metrics(goal.target_amount, goal.saved, goal.target_date, today, today)
            counts[m["status"]] += 1
            total_target += goal.target_amount
            total_saved += goal.saved
        return Response({"total_goals": sum(counts.values()), **counts,
                         "total_target": money(total_target), "total_saved": money(total_saved)})

    @extend_schema(methods=["get"], responses=ContributionSerializer(many=True))
    @extend_schema(methods=["post"], request=ContributionSerializer, responses={201: inline_serializer(
        "ContributionCreated", {"contribution": ContributionSerializer(), "goal": GoalSerializer()})})
    @action(detail=True, methods=["get", "post"], url_path="contributions")
    def contributions(self, request, pk=None):
        goal = self.get_object()  # scoped to the user: someone else's goal is a 404
        if request.method == "GET":
            page = self.paginate_queryset(goal.contributions.all())
            return self.get_paginated_response(ContributionSerializer(page, many=True, context=self.get_serializer_context()).data)
        serializer = ContributionSerializer(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        contribution = serializer.save(goal=goal)
        services.check_completion(goal)
        return Response({"contribution": ContributionSerializer(contribution, context=self.get_serializer_context()).data,
                         "goal": self._fresh(goal)}, status=status.HTTP_201_CREATED)

    @extend_schema(responses={200: GoalSerializer})
    @action(detail=True, methods=["delete"], url_path=r"contributions/(?P<contribution_id>\d+)")
    def delete_contribution(self, request, pk=None, contribution_id=None):
        """Undo a mistaken contribution. Returns the goal with its updated progress."""
        goal = self.get_object()
        get_object_or_404(goal.contributions, pk=contribution_id).delete()
        return Response(self._fresh(goal))
