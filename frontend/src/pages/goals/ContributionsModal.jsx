import { useState } from "react";
import { PiggyBank, RefreshCw, Trash2 } from "lucide-react";
import { deleteContribution, listContributions } from "@/api/goals";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { formatDate, formatMoney } from "@/utils/format";

const PAGE_SIZE = 8;

/** The history of what was put towards a goal, with a way to undo a mistake. */
export function ContributionsModal({ goal, onClose, onGoalChanged }) {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.profile.currency;
  const [page, setPage] = useState(1);
  const [confirming, setConfirming] = useState(null);   // the contribution being deleted (confirmed inline, no second dialog)
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useFetch(({ signal }) => listContributions(goal.id, { page_size: PAGE_SIZE, ...(page > 1 ? { page } : {}) }, { signal }), [goal.id, page]);

  async function remove(c) {
    setBusy(true);
    try {
      const updated = await deleteContribution(goal.id, c.id);
      toast.success("Contribution removed");
      setConfirming(null);
      onGoalChanged(updated);
      if (data.results.length === 1 && page > 1) setPage(page - 1); else reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  let body;
  if (loading && !data) body = <div className="space-y-2" aria-busy="true"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>;
  else if (error) body = <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  else if (data.count === 0) body = <EmptyState icon={PiggyBank} title="Nothing added yet" description="Contributions you add will be listed here." />;
  else {
    body = (
      <>
        <ul className="divide-y divide-line">
          {data.results.map((c) => (
            <li key={c.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">{c.note || "Contribution"}</p>
                <p className="text-[13px] text-ink-faint">{formatDate(c.date)}</p>
              </div>
              {confirming?.id === c.id ? (
                <div className="flex items-center gap-2">
                  <span className="text-[13px] text-ink-soft">Remove this?</span>
                  <Button size="sm" variant="danger" loading={busy} onClick={() => remove(c)}>Remove</Button>
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirming(null)}>Keep</Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <p className="figure text-sm font-medium text-ink">{formatMoney(c.amount, currency)}</p>
                  <button type="button" onClick={() => setConfirming(c)} aria-label={`Remove contribution of ${formatMoney(c.amount, currency)} on ${formatDate(c.date)}`}
                    className="grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-danger"><Trash2 className="size-4" aria-hidden="true" /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {data.count > PAGE_SIZE && <div className="-mx-6 -mb-4 mt-2"><Pagination page={page} pageSize={PAGE_SIZE} count={data.count} onPage={setPage} /></div>}
      </>
    );
  }

  return <Modal open onClose={onClose} title={`${goal.name}: contributions`} description={`${formatMoney(goal.saved_amount, currency)} saved of ${formatMoney(goal.target_amount, currency)}`}>{body}</Modal>;
}
