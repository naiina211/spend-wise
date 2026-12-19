from datetime import timedelta
from decimal import Decimal

from rest_framework import serializers

from apps.transactions.serializers import CategorySummarySerializer, VisibleCategoryField
from common.timeutils import user_today

from .models import RecurringTransaction

PAST_WINDOW_DAYS = 366      # how far back a rule may start (those occurrences are created immediately)
FUTURE_WINDOW_DAYS = 3650


class RecurringTransactionSerializer(serializers.ModelSerializer):
    category = VisibleCategoryField(error_messages={"does_not_exist": "Invalid category.", "incorrect_type": "Invalid category."})
    category_detail = CategorySummarySerializer(source="category", read_only=True)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    description = serializers.CharField(max_length=255)
    notes = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    status = serializers.CharField(read_only=True)

    class Meta:
        model = RecurringTransaction
        fields = ("id", "type", "category", "category_detail", "amount", "description", "payment_method", "notes",
                  "frequency", "start_date", "end_date", "next_due_date", "occurrences_generated", "is_active",
                  "status", "created_at", "updated_at")
        read_only_fields = ("id", "next_due_date", "occurrences_generated", "is_active", "created_at", "updated_at")

    def validate_description(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        return value

    def validate(self, attrs):
        inst = self.instance
        category = attrs.get("category", getattr(inst, "category", None))
        rtype = attrs.get("type", getattr(inst, "type", None))
        if category and rtype and category.type != rtype:
            raise serializers.ValidationError({"category": f"An {category.type} category cannot be used for an {rtype} transaction."})

        if inst:  # the schedule's identity cannot change; create a new rule instead
            for field in ("type", "frequency", "start_date"):
                if field in attrs and attrs[field] != getattr(inst, field):
                    raise serializers.ValidationError({field: f"The {field.replace('_', ' ')} cannot be changed. Delete this rule and create a new one."})
        else:
            today = user_today(self.context["request"].user)
            start = attrs["start_date"]
            if start < today - timedelta(days=PAST_WINDOW_DAYS) or start > today + timedelta(days=FUTURE_WINDOW_DAYS):
                raise serializers.ValidationError({"start_date": "The start date must be within the last year or the next 10 years."})

        start = attrs.get("start_date", getattr(inst, "start_date", None))
        end = attrs.get("end_date", getattr(inst, "end_date", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end_date": "The end date cannot be before the start date."})
        return attrs

    def update(self, instance, validated_data):
        instance = super().update(instance, validated_data)
        if instance.end_date and instance.next_due_date > instance.end_date and instance.is_active:
            instance.is_active = False  # the new end date means nothing is left to generate
            instance.save(update_fields=["is_active", "updated_at"])
        return instance
