from datetime import timedelta

from rest_framework import serializers

MAX_RANGE_DAYS = 366 * 5


class DateRangeSerializer(serializers.Serializer):
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)

    def validate(self, attrs):
        start, end = attrs.get("date_from"), attrs.get("date_to")
        if start and end:
            if start > end:
                raise serializers.ValidationError({"date_from": "date_from must be on or before date_to."})
            if end - start > timedelta(days=MAX_RANGE_DAYS):
                raise serializers.ValidationError("The date range may not exceed 5 years.")
        return attrs


class CategoryBreakdownParams(DateRangeSerializer):
    type = serializers.ChoiceField(choices=["expense", "income"], required=False, default="expense")
    limit = serializers.IntegerField(required=False, min_value=1, max_value=50)
