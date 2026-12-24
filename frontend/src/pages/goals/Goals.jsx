import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, RefreshCw, Target } from "lucide-react";
import { deleteGoal, fetchGoalsSummary, listGoals } from "@/api/goals";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Segmented } from "@/components/ui/Segmented";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { percentOf, toCents } from "@/utils/cents";
import { notifyNotificationsChanged } from "@/utils/events";
import { formatMoney, formatPercent } from "@/utils/format";
import { ContributionModal } from "./ContributionModal";
import { ContributionsModal } from "./ContributionsModal";
import { GoalCard } from "./GoalCard";
import { GoalModal } from "./GoalModal";

const PAGE_SIZE = 12;
const FILTERS = [{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "completed", label: "Reached" }, { value: "overdue", label: "Overdue" }];

export default function Goals() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.profile.currency;

  const [params, setParams] = useSearchParams();
  const status = FILTERS.some((f) => f.value && f.value === params.get("status")) ? params.get("status") : "";
  const pageNumber = Number(params.get("page"));
  const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  const setStatus = (value) => setParams(value ? { status: value } : {}, { replace: true });
  const setPage = (next) => setParams({ ...(status ? { status } : {}), ...(next > 1 ? { page: String(next) } : {}) });

  const goals = useFetch(({ signal }) => listGoals({ page_size: PAGE_SIZE, ...(status ? { status } : {}), ...(page > 1 ? { page } : {}) }, { signal }), [status, page]);
  const summary = useFetch(fetchGoalsSummary, []);
  const { data, error, loading, reload, mutate } = goals;

  const [modal, setModal] = useState(null);   // { type: "goal" | "contribute" | "history", goal? }
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // A goal changed (a contribution was added or removed): show it at once, then sync with the server.
  function applyGoal(updated) {
    mutate((d) => ({ ...d, results: d.results.map((g) => (g.id === updated.id ? updated : g)) }));
    reload();
    summary.reload();
    notifyNotificationsChanged();       // reaching a goal creates a notification
  }

  async function confirmDelete() {
    setDeleteBusy(true);
    try {
      await deleteGoal(deleting.id);
      toast.success("Goal deleted");
      const wasOnlyOne = data.results.length === 1 && page > 1;
      setDeleting(null);
      summary.reload();
      if (wasOnlyOne) setPage(page - 1); else reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  const s = summary.data;
  const overallPercent = s && toCents(s.total_target) > 0n ? percentOf(toCents(s.total_saved), toCents(s.total_target)) : null;

  let body;
  if (loading && !data) {
    body = <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Loading goals">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-64" />)}</div>;
  } else if (error) {
    body = <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  } else if (data.count === 0) {
    body = (
      <Card>
        {status ? (
          <EmptyState icon={Target} title="No goals here" description="No goals match this filter."><Button variant="secondary" onClick={() => setStatus("")}>Show all goals</Button></EmptyState>
        ) : (
          <EmptyState icon={Target} title="No savings goals yet" description="Pick something to save for, set a target and a date, and track your progress here.">
            <Button onClick={() => setModal({ type: "goal" })}><Plus className="size-4" aria-hidden="true" />Create your first goal</Button>
          </EmptyState>
        )}
      </Card>
    );
  } else {
    body = (
      <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading || undefined}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.results.map((goal) => (
            <GoalCard key={goal.id} goal={goal} currency={currency}
              onAdd={() => setModal({ type: "contribute", goal })} onEdit={() => setModal({ type: "goal", goal })}
              onHistory={() => setModal({ type: "history", goal })} onDelete={() => setDeleting(goal)} />
          ))}
        </div>
        {data.count > PAGE_SIZE && <Card className="mt-4 overflow-hidden"><Pagination page={page} pageSize={PAGE_SIZE} count={data.count} onPage={setPage} /></Card>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented legend="Show" hideLegend name="goal-filter" value={status} onChange={setStatus} options={FILTERS} />
        <Button onClick={() => setModal({ type: "goal" })}><Plus className="size-4" aria-hidden="true" />New goal</Button>
      </div>

      {s && s.total_goals > 0 && (
        <Card className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
            <div>
              <p className="text-[13px] font-medium text-ink-soft">Saved across all goals</p>
              <p className="figure mt-1 text-2xl font-semibold text-ink">{formatMoney(s.total_saved, currency)} <span className="text-base font-normal text-ink-faint">of {formatMoney(s.total_target, currency)}</span></p>
            </div>
            <p className="text-sm text-ink-soft">{s.active} active · {s.completed} reached{s.overdue > 0 ? ` · ${s.overdue} overdue` : ""}</p>
          </div>
          {overallPercent !== null && <div className="mt-4 flex items-center gap-3"><div className="flex-1"><ProgressBar value={overallPercent} tone="brand" label="Total saved across goals" /></div><span className="figure text-[13px] text-ink-soft">{formatPercent(overallPercent)}</span></div>}
        </Card>
      )}

      {body}

      {modal?.type === "goal" && (
        <GoalModal key={modal.goal?.id ?? "new"} goal={modal.goal} onClose={() => setModal(null)}
          onSaved={(saved, wasEdit) => { setModal(null); toast.success(wasEdit ? "Goal updated" : "Goal created"); reload(); summary.reload(); notifyNotificationsChanged(); }} />
      )}
      {modal?.type === "contribute" && (
        <ContributionModal goal={modal.goal} onClose={() => setModal(null)}
          onSaved={(updated) => { setModal(null); applyGoal(updated); toast.success(updated.status === "completed" ? `You reached your goal: ${updated.name}` : "Contribution added"); }} />
      )}
      {modal?.type === "history" && <ContributionsModal goal={data.results.find((g) => g.id === modal.goal.id) ?? modal.goal} onClose={() => setModal(null)} onGoalChanged={applyGoal} />}

      <ConfirmDialog open={Boolean(deleting)} title="Delete this goal?" loading={deleteBusy} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {deleting && <><p className="font-medium text-ink">{deleting.name}</p><p>{formatMoney(deleting.saved_amount, currency)} saved of {formatMoney(deleting.target_amount, currency)}</p>
          <p className="mt-2">Its contribution history is deleted too. This can't be undone.</p></>}
      </ConfirmDialog>
    </div>
  );
}
