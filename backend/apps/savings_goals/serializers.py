from datetime import timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db.models import Sum
from rest_framework import serializers

from common.money import ZERO, money
from common.timeutils import user_today

from . import services
from .models import SavingsContribution, SavingsGoal

MAX_YEARS_AHEAD = 50


class GoalSerializer(serializers.ModelSerializer):
    name = serializers.CharField(max_length=100)
    target_amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    target_date = serializers.DateField(required=False, allow_null=True, default=None)
    saved_amount = serializers.SerializerMethodField()
    remaining_amount = serializers.SerializerMethodField()
    percent_complete = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    days_left = serializers.SerializerMethodField()
    required_monthly = serializers.SerializerMethodField()
    on_track = serializers.SerializerMethodField()

    class Meta:
        model = SavingsGoal
        fields = ("id", "name", "target_amount", "target_date", "saved_amount", "remaining_amount", "percent_complete",
                  "status", "days_left", "required_monthly", "on_track", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    # ---- derived values: computed once per object and cached on it ----
    def _metrics(self, goal):
        cached = getattr(goal, "_metrics", None)
        if cached is None:
            saved = getattr(goal, "saved", None)  # annotated by the viewset's queryset (no per-row query)
            if saved is None:
                saved = goal.contributions.aggregate(t=Sum("amount"))["t"] or ZERO
            user = self.context["request"].user
            today = self.context.get("today") or user_today(user)
            start = goal.created_at.astimezone(ZoneInfo(user.profile.timezone)).date() if goal.created_at else today
            cached = goal._metrics = services.goal_metrics(goal.target_amount, saved, goal.target_date, start, today)
        return cached

    def get_saved_amount(self, goal) -> str: return money(self._metrics(goal)["saved"])
    def get_remaining_amount(self, goal) -> str: return money(self._metrics(goal)["remaining"])
    def get_percent_complete(self, goal) -> float: return self._metrics(goal)["percent_complete"]
    def get_status(self, goal) -> str: return self._metrics(goal)["status"]
    def get_days_left(self, goal) -> int | None: return self._metrics(goal)["days_left"]
    def get_on_track(self, goal) -> bool | None: return self._metrics(goal)["on_track"]

    def get_required_monthly(self, goal) -> str | None:
        value = self._metrics(goal)["required_monthly"]
        return None if value is None else money(value)

    # ---- validation ----
    def validate_name(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        user = self.context["request"].user
        clash = SavingsGoal.objects.filter(user=user, name__iexact=value)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError("You already have a goal with this name.")
        return value

    def validate_target_date(self, value):
        if value is None:
            return value
        today = user_today(self.context["request"].user)
        changed = not self.instance or value != self.instance.target_date
        if changed and value < today:
            raise serializers.ValidationError("The target date cannot be in the past.")
        if value > today + timedelta(days=366 * MAX_YEARS_AHEAD):
            raise serializers.ValidationError(f"The target date must be within {MAX_YEARS_AHEAD} years.")
        return value


class ContributionSerializer(serializers.ModelSerializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    date = serializers.DateField(required=False)
    note = serializers.CharField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = SavingsContribution
        fields = ("id", "amount", "date", "note", "created_at")
        read_only_fields = ("id", "created_at")

    def validate_date(self, value):
        if value > user_today(self.context["request"].user):
            raise serializers.ValidationError("A contribution cannot be dated in the future.")
        return value

    def validate(self, attrs):
        attrs.setdefault("date", user_today(self.context["request"].user))
        return attrs
