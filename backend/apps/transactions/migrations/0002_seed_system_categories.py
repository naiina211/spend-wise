from django.db import migrations

# (name, lucide icon, colour). Inlined on purpose: migrations must not depend on app code that may change.
EXPENSE = [
    ("Food", "utensils", "#F97316"), ("Shopping", "shopping-bag", "#EC4899"),
    ("Transportation", "car", "#0EA5E9"), ("Education", "graduation-cap", "#6366F1"),
    ("Entertainment", "clapperboard", "#A855F7"), ("Healthcare", "heart-pulse", "#EF4444"),
    ("Bills", "receipt", "#EAB308"), ("Rent", "home", "#14B8A6"),
    ("Travel", "plane", "#3B82F6"), ("Others", "circle-ellipsis", "#64748B"),
]
INCOME = [
    ("Salary", "briefcase", "#10B981"), ("Freelancing", "laptop", "#22C55E"),
    ("Investments", "trending-up", "#06B6D4"), ("Business", "store", "#84CC16"),
    ("Gifts", "gift", "#F43F5E"), ("Others", "circle-ellipsis", "#64748B"),
]


def seed(apps, schema_editor):
    Category = apps.get_model("transactions", "Category")
    for ctype, rows in (("expense", EXPENSE), ("income", INCOME)):
        for name, icon, color in rows:
            # Idempotent: safe to re-run, and never touches users' own categories.
            Category.objects.update_or_create(user=None, name=name, type=ctype,
                                              defaults={"icon": icon, "color": color})


class Migration(migrations.Migration):
    dependencies = [("transactions", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
