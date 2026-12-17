from django.contrib import admin

from .models import SavingsContribution, SavingsGoal


class ContributionInline(admin.TabularInline):
    model = SavingsContribution
    extra = 0


@admin.register(SavingsGoal)
class SavingsGoalAdmin(admin.ModelAdmin):
    list_display = ("name", "user", "target_amount", "target_date")
    raw_id_fields = ("user",)
    inlines = [ContributionInline]
