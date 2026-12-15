from .models import Notification


def notify(user, type, title, message, dedupe_key=None, metadata=None) -> bool:
    """Create a notification. Returns False (and does nothing) if one with the same dedupe_key exists.

    Safe under concurrency: the unique constraint is the arbiter, get_or_create handles the race.
    """
    if dedupe_key is None:
        Notification.objects.create(user=user, type=type, title=title, message=message, metadata=metadata or {})
        return True
    _, created = Notification.objects.get_or_create(
        user=user, dedupe_key=dedupe_key,
        defaults={"type": type, "title": title, "message": message, "metadata": metadata or {}},
    )
    return created
