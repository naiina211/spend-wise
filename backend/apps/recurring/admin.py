from django.contrib import admin

from .models import RecurringTransaction


@admin.register(RecurringTransaction)
class RecurringTransactionAdmin(admin.ModelAdmin):
    list_display = ("description", "user", "frequency", "amount", "next_due_date", "is_active")
    list_filter = ("frequency", "is_active", "type")
    raw_id_fields = ("user", "category")
