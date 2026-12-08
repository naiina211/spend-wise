"""Base classes that make data isolation the default rather than something to remember."""
from rest_framework import viewsets


class UserScopedViewSet(viewsets.ModelViewSet):
    """Every query is filtered to request.user and every create is owned by request.user.

    Objects belonging to other users are *not found* (404), not forbidden (403),
    so their existence is never revealed.
    """

    def get_queryset(self):
        return super().get_queryset().filter(user=self.request.user)

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)
