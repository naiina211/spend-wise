from django.db import transaction as db_transaction
from django.db.models import ProtectedError, Q
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.response import Response

from common.viewsets import UserScopedViewSet

from .csv_export import stream_transactions_csv
from .filters import TransactionFilter
from .models import Category, Transaction
from .serializers import CategorySerializer, TransactionSerializer, visible_categories


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "conflict"
    default_detail = "Conflict."

    def __init__(self, detail=None, code=None, extra=None):
        super().__init__(detail, code)
        self.extra = extra   # surfaced to clients as error.details


class CategoryViewSet(viewsets.ModelViewSet):
    """System categories are visible but read-only; custom ones are private to their owner."""

    serializer_class = CategorySerializer
    pagination_class = None  # small, bounded list
    filterset_fields = ["type"]
    search_fields = ["name"]

    def get_queryset(self):
        return visible_categories(self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def _require_custom(self, obj):
        if obj.is_system:
            raise PermissionDenied("System categories cannot be modified.")

    def perform_update(self, serializer):
        self._require_custom(serializer.instance)
        serializer.save()

    @extend_schema(parameters=[OpenApiParameter("reassign_to", int, description="Move this category's transactions and recurring payments here first")])
    def destroy(self, request, *args, **kwargs):
        category = self.get_object()
        self._require_custom(category)
        used = {"transactions": category.transactions.count(), "recurring": category.recurring_transactions.count()}
        if not (used["transactions"] or used["recurring"]):
            try:
                category.delete()
            except ProtectedError:  # something was added concurrently
                raise Conflict("This category is in use.", code="category_in_use", extra=used)
            return Response(status=status.HTTP_204_NO_CONTENT)

        target_id = request.query_params.get("reassign_to")
        if not target_id:
            raise Conflict(f"This category is used by {used['transactions']} transaction(s) and {used['recurring']} recurring payment(s). "
                           "Pass ?reassign_to=<category id> to move them first.", code="category_in_use", extra=used)
        target = visible_categories(request.user).filter(pk=target_id if str(target_id).isdigit() else 0).first()
        if target is None or target.pk == category.pk or target.type != category.type:
            raise ValidationError({"reassign_to": "Choose a different category of the same type."})
        try:
            with db_transaction.atomic():
                # Everything that points at this category moves with it, or the database (rightly) refuses the delete.
                category.transactions.update(category=target)
                category.recurring_transactions.update(category=target)
                category.delete()   # budgets set for this category go with it
        except ProtectedError:
            raise Conflict("This category is in use.", code="category_in_use", extra=used)
        return Response(status=status.HTTP_204_NO_CONTENT)


class TransactionViewSet(UserScopedViewSet):
    serializer_class = TransactionSerializer
    queryset = Transaction.objects.select_related("category")  # one JOIN, no per-row category queries
    filterset_class = TransactionFilter
    search_fields = ["description", "notes", "category__name"]
    ordering_fields = ["date", "amount", "created_at"]
    ordering = ["-date", "-id"]

    @extend_schema(responses={(200, "text/csv"): bytes})
    @action(detail=False, methods=["get"])
    def export(self, request):
        """CSV of the user's transactions. Honors the same filters/search/ordering as the list."""
        return stream_transactions_csv(self.filter_queryset(self.get_queryset()))
