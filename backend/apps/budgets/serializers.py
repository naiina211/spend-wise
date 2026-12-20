import re
from datetime import date
from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.transactions.serializers import CategorySummarySerializer, VisibleCategoryField

from .models import Budget

_MONTH_RE = re.compile(r"^(\d{4})-(\d{2})(?:-\d{2})?$")


def parse_month(value) -> date:
    match = _MONTH_RE.match(str(value or "").strip())
    if not match or not (1 <= int(match[2]) <= 12) or not (2000 <= int(match[1]) <= 2100):
        raise serializers.ValidationError("Use the format YYYY-MM (e.g. 2026-03).")
    return date(int(match[1]), int(match[2]), 1)


@extend_schema_field({"type": "string", "pattern": r"^\d{4}-\d{2}$", "example": "2026-03"})
class MonthField(serializers.Field):
    """Accepts 'YYYY-MM' (or a full date) and always stores the 1st of that month."""

    def to_internal_value(self, data):
        return parse_month(data)

    def to_representation(self, value):
        return value.strftime("%Y-%m")


class BudgetSerializer(serializers.ModelSerializer):
    category = VisibleCategoryField(required=False, allow_null=True, default=None,
                                    error_messages={"does_not_exist": "Invalid category.", "incorrect_type": "Invalid category."})
    category_detail = CategorySummarySerializer(source="category", read_only=True)
    month = MonthField()
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))

    class Meta:
        model = Budget
        fields = ("id", "category", "category_detail", "month", "amount", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate(self, attrs):
        user = self.context["request"].user
        if self.instance:  # only the amount may change; a different category/month is a different budget
            for field in ("category", "month"):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError({field: f"The budget's {field} cannot be changed. Create a new budget instead."})
            return attrs
        category, month = attrs.get("category"), attrs["month"]
        if category is not None and category.type != "expense":
            raise serializers.ValidationError({"category": "Budgets can only be set for expense categories."})
        if Budget.objects.filter(user=user, category=category, month=month).exists():
            what = f"A budget for {category.name} already exists" if category else "An overall budget already exists"
            raise serializers.ValidationError(f"{what} for {month:%B %Y}.")
        return attrs
