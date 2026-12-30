from django.urls import path

from . import views

urlpatterns = [
    path("dashboard/summary/", views.DashboardSummaryView.as_view(), name="dashboard-summary"),
    path("insights/", views.InsightsView.as_view(), name="insights"),
    path("analytics/income-vs-expense/", views.IncomeVsExpenseView.as_view(), name="analytics-income-vs-expense"),
    path("analytics/category-breakdown/", views.CategoryBreakdownView.as_view(), name="analytics-category-breakdown"),
    path("analytics/weekly-trend/", views.WeeklyTrendView.as_view(), name="analytics-weekly-trend"),
    path("analytics/monthly-comparison/", views.MonthlyComparisonView.as_view(), name="analytics-monthly-comparison"),
    path("analytics/savings-trend/", views.SavingsTrendView.as_view(), name="analytics-savings-trend"),
    path("analytics/prediction/", views.PredictionView.as_view(), name="analytics-prediction"),
    path("analytics/report/export/", views.ReportExportView.as_view(), name="analytics-report-export"),
]
