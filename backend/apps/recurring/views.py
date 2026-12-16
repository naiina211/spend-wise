import logging

from django.db.models import ProtectedError  # noqa: F401  (kept for symmetry with other apps)
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import action
from rest_framework.response import Response

from common.viewsets import UserScopedViewSet

from . import services
from .models import RecurringTransaction
from .serializers import RecurringTransactionSerializer

logger = logging.getLogger(__name__)


class RecurringTransactionViewSet(UserScopedViewSet):
    serializer_class = RecurringTransactionSerializer
    queryset = RecurringTransaction.objects.select_related("category")
    filterset_fields = ["is_active", "type", "frequency"]
    search_fields = ["description"]
    ordering_fields = ["next_due_date", "amount", "created_at"]

    def perform_create(self, serializer):
        rule = serializer.save(user=self.request.user)
        try:  # a rule starting today (or in the past) should produce its transactions right away
            services.generate_for_rule(rule.pk)
        except Exception:  # noqa: BLE001
            logger.exception("Immediate generation failed for rule %s; the scheduled job will retry", rule.pk)

    def _fresh(self, rule):
        return self.get_serializer(RecurringTransaction.objects.select_related("category").get(pk=rule.pk)).data

    @extend_schema(request=None, responses=RecurringTransactionSerializer)
    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        rule = self.get_object()
        if rule.is_active:
            rule.is_active = False
            rule.save(update_fields=["is_active", "updated_at"])
        return Response(self._fresh(rule))

    @extend_schema(request=None, responses=RecurringTransactionSerializer)
    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        rule = services.resume(self.get_object())
        services.generate_for_rule(rule.pk)  # if it is due today, create it now
        return Response(self._fresh(rule))
