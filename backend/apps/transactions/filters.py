from django_filters import rest_framework as filters

from .models import Transaction


class TransactionFilter(filters.FilterSet):
    date_from = filters.DateFilter(field_name="date", lookup_expr="gte")
    date_to = filters.DateFilter(field_name="date", lookup_expr="lte")
    min_amount = filters.NumberFilter(field_name="amount", lookup_expr="gte")
    max_amount = filters.NumberFilter(field_name="amount", lookup_expr="lte")
    # A plain number (not a model choice) so the API never confirms whether someone else's category ID exists.
    category = filters.NumberFilter(field_name="category_id")

    class Meta:
        model = Transaction
        fields = ["type", "payment_method", "category", "date_from", "date_to", "min_amount", "max_amount"]
