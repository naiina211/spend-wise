"""Recurring-transaction engine.

`generate_due_transactions()` is the single entry point. Today it is called by the `generate_recurring`
management command (cron). To move to Celery later, wrap it in a task; nothing in here changes:

    @shared_task
    def generate_recurring():
        return dataclasses.asdict(generate_due_transactions())

Idempotency (three layers):
  1. DB: UNIQUE(recurring_source, date) on Transaction, so a duplicate cannot exist.
  2. Row lock: each rule is processed in its own transaction under SELECT ... FOR UPDATE SKIP LOCKED,
     so two workers never process the same rule at once.
  3. Progress is saved in the same transaction as the inserts, so a crash rolls back both together.
"""
import logging
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from django.db import transaction
from django.utils import timezone

from apps.notifications.models import NotificationType
from apps.notifications.services import notify
from apps.transactions.models import Transaction
from apps.transactions.views import Conflict
from common.timeutils import user_today

from .models import RecurringTransaction
from .schedule import nth_occurrence

logger = logging.getLogger(__name__)
MAX_PER_RULE = 400  # safety valve per run; a daily rule backfilled by the API's 1-year window needs at most 367


@dataclass
class GenerationResult:
    rules_processed: int = 0
    transactions_created: int = 0
    errors: int = 0


def _generate(rule: RecurringTransaction, today: date) -> list[Transaction]:
    """Create every occurrence that is due up to `today` and advance the rule. Caller holds the lock."""
    created = []
    while (rule.next_due_date <= today and (rule.end_date is None or rule.next_due_date <= rule.end_date)
           and len(created) < MAX_PER_RULE):
        tx, was_created = Transaction.objects.get_or_create(
            recurring_source=rule, date=rule.next_due_date,
            defaults={"user": rule.user, "category": rule.category, "type": rule.type, "amount": rule.amount,
                      "description": rule.description, "payment_method": rule.payment_method, "notes": rule.notes})
        if was_created:  # if it already exists (e.g. a concurrent run) we just move on, never duplicate
            created.append(tx)
        rule.occurrences_generated += 1
        rule.next_due_date = nth_occurrence(rule.start_date, rule.frequency, rule.occurrences_generated)
    if rule.end_date and rule.next_due_date > rule.end_date:
        rule.is_active = False  # finished
    rule.save(update_fields=["occurrences_generated", "next_due_date", "is_active", "updated_at"])
    return created


def _announce(rule: RecurringTransaction, created: list[Transaction]) -> None:
    currency = getattr(getattr(rule.user, "profile", None), "currency", "USD")
    amount = f"{currency} {rule.amount:,.2f}"
    last = created[-1].date
    if len(created) == 1:
        message = f"{rule.description} ({amount}, {rule.type}) was added for {last:%d %b %Y}."
    else:
        message = (f"{len(created)} transactions for {rule.description} ({amount} each, {rule.type}) were added, "
                   f"from {created[0].date:%d %b %Y} to {last:%d %b %Y}.")
    notify(rule.user, NotificationType.RECURRING_GENERATED, "Recurring transaction added", message,
           dedupe_key=f"recurring:{rule.id}:{last.isoformat()}",
           metadata={"recurring_id": rule.id, "count": len(created), "last_date": last.isoformat()})


def _process_rule(pk: int, as_of: date | None, now: datetime) -> int | None:
    """Process one rule in its own transaction. Returns how many transactions were created, or None if
    the rule was skipped (locked by another worker, paused, or no longer due)."""
    with transaction.atomic():
        rule = (RecurringTransaction.objects.select_for_update(skip_locked=True, of=("self",))  # lock only the rule's row
                .select_related("user", "user__profile", "category").filter(pk=pk, is_active=True).first())
        if rule is None:
            return None
        today = as_of or user_today(rule.user, now)  # each user's own "today"
        if rule.next_due_date > today:
            return None
        created = _generate(rule, today)
        if created:
            _announce(rule, created)
        return len(created)


def generate_due_transactions(as_of: date | None = None, now: datetime | None = None) -> GenerationResult:
    """Generate all due transactions. `as_of` forces one cut-off date for everyone (tests, backfills);
    otherwise each user's own local date is used. One failing rule never stops the others."""
    now = now or timezone.now()
    # Cheap pre-filter on the index. +1 day covers users who are ahead of UTC; exact per-user check follows.
    horizon = as_of or (now.date() + timedelta(days=1))
    pks = list(RecurringTransaction.objects.filter(is_active=True, next_due_date__lte=horizon)
               .order_by("next_due_date", "id").values_list("pk", flat=True))
    result = GenerationResult()
    for pk in pks:
        try:
            created = _process_rule(pk, as_of, now)
        except Exception:  # noqa: BLE001 (the rule's transaction rolled back; keep going)
            logger.exception("Recurring rule %s failed", pk)
            result.errors += 1
            continue
        if created is not None:
            result.rules_processed += 1
            result.transactions_created += created
    return result


def generate_for_rule(pk: int, now: datetime | None = None) -> int:
    """Generate what is due for one rule right now (used when a rule is created or resumed)."""
    return _process_rule(pk, None, now or timezone.now()) or 0


def resume(rule: RecurringTransaction) -> RecurringTransaction:
    """Reactivate a paused rule. Occurrences that fell due while paused are *skipped*, not back-filled."""
    with transaction.atomic():
        rule = RecurringTransaction.objects.select_for_update(of=("self",)).select_related("user", "user__profile").get(pk=rule.pk)
        if rule.is_active:
            return rule
        if rule.status == "completed":
            raise Conflict("This recurring transaction has ended and cannot be resumed.", code="recurring_ended")
        today = user_today(rule.user)
        while rule.next_due_date < today:
            rule.occurrences_generated += 1
            rule.next_due_date = nth_occurrence(rule.start_date, rule.frequency, rule.occurrences_generated)
        if rule.end_date and rule.next_due_date > rule.end_date:
            raise Conflict("Every remaining occurrence has already passed, so there is nothing to resume.",
                           code="recurring_ended")
        rule.is_active = True
        rule.save(update_fields=["occurrences_generated", "next_due_date", "is_active", "updated_at"])
    return rule
