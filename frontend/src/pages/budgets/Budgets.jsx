import { lazy, Suspense, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, RefreshCw, Wallet } from "lucide-react";
import { deleteBudget, fetchBudgetSummary } from "@/api/budgets";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { MonthSwitcher } from "@/components/MonthSwitcher";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/context/CategoriesContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { currentMonth } from "@/utils/dates";
import { notifyNotificationsChanged } from "@/utils/events";
import { formatMoney, formatMonth } from "@/utils/format";
import { BudgetModal } from "./BudgetModal";
import { CategoryBudgetRow, OverallBudgetCard } from "./BudgetRows";

const BudgetChart = lazy(() => import("./BudgetChart"));   // charts load only when there is something to draw
const VALID_MONTH = /^(20\d{2}|2100)-(0[1-9]|1[0-2])$/;

export default function Budgets() {
  const { user } = useAuth();
  const { expense } = useCategories();
  const toast = useToast();
  const currency = user.profile.currency;
  const thisMonth = currentMonth(user.profile.timezone);

  const [params, setParams] = useSearchParams();
  const requested = params.get("month") ?? "";
  const month = VALID_MONTH.test(requested) ? requested : thisMonth;
  const setMonth = (next) => setParams(next === thisMonth ? {} : { month: next });

  const { data, error, loading, reload } = useFetch(({ signal }) => fetchBudgetSummary(month, { signal }), [month]);

  const [modal, setModal] = useState(null);      // null | { budget?, preset? }
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const available = useMemo(() => {
    const used = new Set((data?.categories ?? []).map((c) => c.category.id));
    return expense.filter((c) => !used.has(c.id));
  }, [data, expense]);
  const overallAvailable = data ? !data.overall : false;
  const canAdd = Boolean(data) && (overallAvailable || available.length > 0);

  function afterChange(message) {
    toast.success(message);
    reload();
    notifyNotificationsChanged();   // lowering a budget can raise an alert immediately
  }

  async function confirmDelete() {
    setDeleteBusy(true);
    try {
      await deleteBudget(deleting.id);
      setDeleting(null);
      afterChange("Budget deleted");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  let body;
  if (loading && !data) {
    body = <div className="space-y-4" aria-busy="true" aria-label="Loading budgets"><Skeleton className="h-48" /><Skeleton className="h-64" /></div>;
  } else if (error) {
    body = <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  } else {
    const { overall, categories } = data;
    body = (
      <div className={`space-y-6 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading || undefined}>
        {overall ? (
          <OverallBudgetCard row={overall} currency={currency}
            onEdit={() => setModal({ budget: { id: overall.budget_id, label: "overall monthly budget", amount: overall.amount } })}
            onDelete={() => setDeleting({ id: overall.budget_id, label: "overall monthly budget", amount: overall.amount })} />
        ) : (
          <Card>
            <EmptyState icon={Wallet} title={`No monthly budget for ${formatMonth(month)}`}
              description={`You've spent ${formatMoney(data.total_spent, currency)} so far. Set an overall limit to see how much of it you've used.`}>
              <Button onClick={() => setModal({ preset: "overall" })}><Plus className="size-4" aria-hidden="true" />Set monthly budget</Button>
            </EmptyState>
          </Card>
        )}

        <section aria-labelledby="category-budgets">
          <h2 id="category-budgets" className="mb-3 text-sm font-semibold text-ink">Category budgets</h2>
          {categories.length === 0 ? (
            <Card className="px-6 py-8 text-center text-sm text-ink-soft">
              <p>No category budgets for {formatMonth(month)}. Limit a category like Food or Shopping to see where your money goes.</p>
              {available.length > 0 && <Button variant="secondary" className="mt-4" onClick={() => setModal({ preset: String(available[0].id) })}><Plus className="size-4" aria-hidden="true" />Add category budget</Button>}
            </Card>
          ) : (
            <Card>
              <ul className="divide-y divide-line">
                {categories.map((row) => (
                  <CategoryBudgetRow key={row.budget_id} row={row} currency={currency}
                    onEdit={() => setModal({ budget: { id: row.budget_id, label: `${row.category.name} budget`, amount: row.amount } })}
                    onDelete={() => setDeleting({ id: row.budget_id, label: `${row.category.name} budget`, amount: row.amount })} />
                ))}
              </ul>
            </Card>
          )}
        </section>

        {categories.length > 0 && (
          <section aria-labelledby="planned-vs-actual">
            <h2 id="planned-vs-actual" className="mb-3 text-sm font-semibold text-ink">Planned vs spent</h2>
            <Card className="p-5">
              <Suspense fallback={<Skeleton className="h-56" />}><BudgetChart categories={categories} currency={currency} /></Suspense>
            </Card>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthSwitcher month={month} thisMonth={thisMonth} onChange={setMonth} />
        <Button onClick={() => setModal({})} disabled={!canAdd} title={data && !canAdd ? "Every budget for this month already exists" : undefined}>
          <Plus className="size-4" aria-hidden="true" />Add budget
        </Button>
      </div>
      {body}

      {modal && (
        <BudgetModal key={modal.budget?.id ?? "new"} budget={modal.budget} preset={modal.preset} month={month} categories={available} overallAvailable={overallAvailable}
          onClose={() => setModal(null)} onSaved={(wasEdit) => { setModal(null); afterChange(wasEdit ? "Budget updated" : "Budget added"); }} />
      )}
      <ConfirmDialog open={Boolean(deleting)} title="Delete this budget?" loading={deleteBusy} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {deleting && <><p className="font-medium text-ink">{deleting.label[0].toUpperCase() + deleting.label.slice(1)}</p><p>{formatMoney(deleting.amount, currency)} for {formatMonth(month)}</p>
          <p className="mt-2">Your spending stays; only the limit is removed.</p></>}
      </ConfirmDialog>
    </div>
  );
}
