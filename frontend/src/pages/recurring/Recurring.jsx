import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Plus, RefreshCw, Repeat, Search, SearchX } from "lucide-react";
import { deleteRecurring, listRecurring, pauseRecurring, resumeRecurring } from "@/api/recurring";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { Segmented } from "@/components/ui/Segmented";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useFetch } from "@/hooks/useFetch";
import { frequencyLabel } from "@/utils/constants";
import { todayIn } from "@/utils/dates";
import { notifyNotificationsChanged } from "@/utils/events";
import { formatMoney } from "@/utils/format";
import { RecurringModal } from "./RecurringModal";
import { RuleRow } from "./RuleRow";

const PAGE_SIZE = 20;
const STATUS = [{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "inactive", label: "Paused or ended" }];
const TYPES = [{ value: "", label: "All" }, { value: "expense", label: "Expenses" }, { value: "income", label: "Income" }];
const pick = (value, options) => (options.some((o) => o.value && o.value === value) ? value : "");

export default function Recurring() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.profile.currency;
  const today = todayIn(user.profile.timezone);

  const [params, setParams] = useSearchParams();
  const status = pick(params.get("status"), STATUS);
  const type = pick(params.get("type"), TYPES);
  const q = (params.get("q") ?? "").slice(0, 100);
  const pageNumber = Number(params.get("page"));
  const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;
  const update = (patch) => {
    const next = { status, type, q, page, ...patch };
    if (!("page" in patch)) next.page = 1;
    const out = {};
    if (next.status) out.status = next.status;
    if (next.type) out.type = next.type;
    if (next.q) out.q = next.q;
    if (next.page > 1) out.page = String(next.page);
    setParams(out, { replace: !("page" in patch) });
  };

  // The search box updates instantly; the list reloads when typing pauses.
  const [search, setSearch] = useState(q);
  const settled = useDebouncedValue(search, 300);
  useEffect(() => { if (settled !== q) update({ q: settled }); }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (q !== settled) setSearch(q); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const apiParams = { ordering: "next_due_date", ...(status ? { is_active: status === "active" } : {}), ...(type ? { type } : {}), ...(q ? { search: q } : {}), ...(page > 1 ? { page } : {}) };
  const { data, error, loading, reload, mutate } = useFetch(({ signal }) => listRecurring(apiParams, { signal }), [status, type, q, page]);

  const [modal, setModal] = useState(null);       // null | "new" | a rule
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const active = Boolean(status || type || q);

  async function toggle(rule) {
    setBusyId(rule.id);
    try {
      const updated = await (rule.status === "active" ? pauseRecurring : resumeRecurring)(rule.id);
      mutate((d) => ({ ...d, results: d.results.map((r) => (r.id === updated.id ? updated : r)) }));
      toast.success(updated.status === "active" ? "Resumed" : "Paused");
      if (updated.status === "active") { reload(); notifyNotificationsChanged(); }   // resuming can add today's payment at once
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  }

  function onSaved(saved, wasEdit) {
    setModal(null);
    const addedNow = !wasEdit && saved.start_date <= today;
    toast.success(wasEdit ? "Recurring payment updated" : addedNow ? "Recurring payment added. The payments already due were added to your transactions." : "Recurring payment added");
    reload();
    notifyNotificationsChanged();
  }

  async function confirmDelete() {
    setDeleteBusy(true);
    try {
      await deleteRecurring(deleting.id);
      toast.success("Recurring payment deleted");
      const wasOnlyOne = data.results.length === 1 && page > 1;
      setDeleting(null);
      if (wasOnlyOne) update({ page: page - 1 }); else reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  let body;
  if (loading && !data) body = <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading recurring payments">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14" />)}</div>;
  else if (error) body = <div className="p-4"><Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert></div>;
  else if (data.count === 0) {
    body = active ? (
      <EmptyState icon={SearchX} title="Nothing matches" description="Try a different search or filter."><Button variant="secondary" onClick={() => { setSearch(""); setParams({}, { replace: true }); }}>Clear filters</Button></EmptyState>
    ) : (
      <EmptyState icon={Repeat} title="No recurring payments yet" description="Add rent, subscriptions or your salary once, and they'll appear in your transactions on schedule.">
        <Button onClick={() => setModal("new")}><Plus className="size-4" aria-hidden="true" />Add recurring payment</Button>
      </EmptyState>
    );
  } else {
    body = (
      <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading || undefined}>
        <ul className="divide-y divide-line">
          {data.results.map((rule) => (
            <RuleRow key={rule.id} rule={rule} currency={currency} today={today} busy={busyId === rule.id}
              onToggle={() => toggle(rule)} onEdit={() => setModal(rule)} onDelete={() => setDeleting(rule)} />
          ))}
        </ul>
        {data.count > PAGE_SIZE && <Pagination page={page} pageSize={PAGE_SIZE} count={data.count} onPage={(next) => update({ page: next })} />}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft" aria-live="polite">{data ? `${data.count} recurring ${data.count === 1 ? "payment" : "payments"}` : "\u00a0"}</p>
        <Button onClick={() => setModal("new")}><Plus className="size-4" aria-hidden="true" />Add recurring payment</Button>
      </div>

      <Card className="p-4">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto] md:items-end">
          <Input label="Search" hideLabel type="search" placeholder="Search by description" value={search} onChange={(e) => setSearch(e.target.value)} leading={<Search className="size-4" aria-hidden="true" />} />
          <Segmented legend="Status" hideLegend name="rec-status" value={status} onChange={(v) => update({ status: v })} options={STATUS} />
          <Segmented legend="Type" hideLegend name="rec-type-filter" value={type} onChange={(v) => update({ type: v })} options={TYPES} />
        </div>
      </Card>

      <Card className="overflow-hidden">{body}</Card>

      {modal && <RecurringModal key={modal === "new" ? "new" : modal.id} rule={modal === "new" ? null : modal} onClose={() => setModal(null)} onSaved={onSaved} />}
      <ConfirmDialog open={Boolean(deleting)} title="Delete this recurring payment?" loading={deleteBusy} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {deleting && <><p className="font-medium text-ink">{deleting.description}</p><p>{formatMoney(deleting.amount, currency)} · {frequencyLabel(deleting.frequency).toLowerCase()}</p>
          <p className="mt-2">It stops adding payments. Transactions it already created stay in your list.</p></>}
      </ConfirmDialog>
    </div>
  );
}
