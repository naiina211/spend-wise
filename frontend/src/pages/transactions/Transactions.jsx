import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, Plus, ReceiptText, RefreshCw, SearchX } from "lucide-react";
import { deleteTransaction, exportTransactions, listTransactions } from "@/api/transactions";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/context/CategoriesContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { saveBlob } from "@/utils/download";
import { formatDate, formatMoney } from "@/utils/format";
import { notifyNotificationsChanged } from "@/utils/events";
import { hasActiveFilters, PAGE_SIZE, parseFilters, toApiParams, toSearchParams } from "./filters";
import { TransactionFilters } from "./TransactionFilters";
import { TransactionModal } from "./TransactionModal";
import { TransactionTable } from "./TransactionTable";

export default function Transactions() {
  const { user } = useAuth();
  const categories = useCategories();
  const toast = useToast();
  const currency = user.profile.currency;

  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const query = toSearchParams(filters).toString();

  // Any change to a filter sends you back to page 1; changing the page does not.
  const update = useCallback((patch) => {
    setParams((prev) => {
      const next = { ...parseFilters(prev), ...patch };
      if (!("page" in patch)) next.page = 1;
      return toSearchParams(next);
    }, { replace: !("page" in patch) });
  }, [setParams]);

  const onFilterChange = (patch) => {
    // Picking "Expenses" while an income category is selected would match nothing: drop the category.
    if (patch.type && filters.category && categories.byId[filters.category]?.type !== patch.type) patch = { ...patch, category: "" };
    update(patch);
  };
  const clearFilters = () => setParams(new URLSearchParams(), { replace: true });

  const { data, error, loading, reload } = useFetch(({ signal }) => listTransactions(toApiParams(filters), { signal }), [query]);

  // A page that no longer exists (for example after deleting its last row elsewhere) falls back to page 1.
  useEffect(() => { if (error?.status === 404 && filters.page > 1) update({ page: 1 }); }, [error]); // eslint-disable-line react-hooks/exhaustive-deps

  const [editing, setEditing] = useState(null);       // null | "new" | a transaction
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  function onSaved(saved, wasEdit) {
    setEditing(null);
    toast.success(wasEdit ? "Transaction updated" : "Transaction added");
    reload();
    notifyNotificationsChanged();
  }

  async function confirmDelete() {
    setDeleteBusy(true);
    try {
      await deleteTransaction(deleting.id);
      toast.success("Transaction deleted");
      const wasOnlyRow = data.results.length === 1 && filters.page > 1;
      setDeleting(null);
      if (wasOnlyRow) update({ page: filters.page - 1 }); else reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function onExport() {
    setExporting(true);
    try {
      const { blob, filename } = await exportTransactions(toApiParams(filters, { paged: false }));
      saveBlob(blob, filename);
      toast.success("Your CSV is downloading");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  }

  const active = hasActiveFilters(filters);
  const count = data?.count ?? 0;

  let body;
  if (loading && !data) {
    body = <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading transactions">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>;
  } else if (error) {
    body = <div className="p-4"><Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert></div>;
  } else if (count === 0) {
    body = active ? (
      <EmptyState icon={SearchX} title="No transactions match these filters" description="Try a different search or widen the dates.">
        <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
      </EmptyState>
    ) : (
      <EmptyState icon={ReceiptText} title="No transactions yet" description="Record your first income or expense and it will show up here.">
        <Button onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden="true" />Add transaction</Button>
      </EmptyState>
    );
  } else {
    body = (
      <div className={loading ? "opacity-60 transition-opacity" : "transition-opacity"} aria-busy={loading || undefined}>
        <TransactionTable items={data.results} currency={currency} sort={filters.sort} onSort={(sort) => update({ sort })} onEdit={setEditing} onDelete={setDeleting} />
        <Pagination page={filters.page} pageSize={PAGE_SIZE} count={count} onPage={(page) => update({ page })} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft" aria-live="polite">{data ? `${count} ${count === 1 ? "transaction" : "transactions"}${active ? " match your filters" : ""}` : "\u00a0"}</p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onExport} loading={exporting} disabled={!data || count === 0}><Download className="size-4" aria-hidden="true" />Export CSV</Button>
          <Button onClick={() => setEditing("new")}><Plus className="size-4" aria-hidden="true" />Add transaction</Button>
        </div>
      </div>

      <TransactionFilters filters={filters} onChange={onFilterChange} onClear={clearFilters} active={active} categories={categories} />
      <Card className="overflow-hidden">{body}</Card>

      {editing && (
        <TransactionModal key={editing === "new" ? "new" : editing.id} transaction={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={onSaved} />
      )}
      <ConfirmDialog open={Boolean(deleting)} title="Delete this transaction?" loading={deleteBusy} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
        {deleting && (
          <>
            <p className="font-medium text-ink">{deleting.description}</p>
            <p>{formatMoney(deleting.amount, currency)} · {formatDate(deleting.date)}</p>
            <p className="mt-2">This can't be undone.</p>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
