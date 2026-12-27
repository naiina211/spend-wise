from decimal import Decimal

from django.db.models import Q
from rest_framework import serializers

from .models import Category, Transaction


def visible_categories(user):
    """System categories plus the user's own. Never anyone else's."""
    return Category.objects.filter(Q(user__isnull=True) | Q(user=user))


class CategorySerializer(serializers.ModelSerializer):
    is_system = serializers.BooleanField(read_only=True)

    class Meta:
        model = Category
        fields = ("id", "name", "type", "icon", "color", "is_system")

    def validate_name(self, value):
        return value.strip()

    def validate(self, attrs):
        user = self.context["request"].user
        if self.instance and "type" in attrs and attrs["type"] != self.instance.type:
            raise serializers.ValidationError({"type": "A category's type cannot be changed."})
        name = attrs.get("name", getattr(self.instance, "name", None))
        ctype = attrs.get("type", getattr(self.instance, "type", None))
        clash = Category.objects.filter(Q(user__isnull=True) | Q(user=user), name__iexact=name, type=ctype)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError({"name": f"An {ctype} category named '{name}' already exists."})
        return attrs


class VisibleCategoryField(serializers.PrimaryKeyRelatedField):
    """Only accepts categories the requesting user may use. Anyone else's looks like a non-existent ID."""

    def get_queryset(self):
        return visible_categories(self.context["request"].user)


class CategorySummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = ("id", "name", "icon", "color")


class TransactionSerializer(serializers.ModelSerializer):
    category = VisibleCategoryField(error_messages={"does_not_exist": "Invalid category.",
                                                    "incorrect_type": "Invalid category."})
    category_detail = CategorySummarySerializer(source="category", read_only=True)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    description = serializers.CharField(max_length=255)
    notes = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    recurring_source = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model = Transaction
        fields = ("id", "type", "category", "category_detail", "amount", "description", "date",
                  "payment_method", "notes", "recurring_source", "created_at", "updated_at")
        read_only_fields = ("id", "recurring_source", "created_at", "updated_at")

    def validate_description(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("This field may not be blank.")
        return value

    def validate(self, attrs):
        category = attrs.get("category", getattr(self.instance, "category", None))
        ttype = attrs.get("type", getattr(self.instance, "type", None))
        if category and ttype and category.type != ttype:
            raise serializers.ValidationError(
                {"category": f"An {category.type} category cannot be used for an {ttype} transaction."})
        return attrs
