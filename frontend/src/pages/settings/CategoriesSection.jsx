import { useState } from "react";
import { Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCategories } from "@/context/CategoriesContext";
import { useToast } from "@/context/ToastContext";
import { CategoryModal } from "./CategoryModal";
import { DeleteCategoryDialog } from "./DeleteCategoryDialog";

const iconButton = "grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-ink";

function Group({ title, items, onEdit, onDelete }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold text-ink">{title} <span className="font-normal text-ink-faint">({items.length})</span></h3>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {items.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="flex min-w-0 items-center gap-3 text-sm text-ink">
              <span className="size-3 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden="true" />
              <span className="truncate">{c.name}</span>
              {c.is_system && <Badge>Default</Badge>}
            </span>
            {!c.is_system && (
              <span className="flex shrink-0 gap-0.5">
                <button type="button" className={iconButton} onClick={() => onEdit(c)} aria-label={`Edit ${c.name}`}><Pencil className="size-4" aria-hidden="true" /></button>
                <button type="button" className={`${iconButton} hover:text-danger`} onClick={() => onDelete(c)} aria-label={`Delete ${c.name}`}><Trash2 className="size-4" aria-hidden="true" /></button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CategoriesSection() {
  const { expense, income, loading, error, reload, categories } = useCategories();
  const toast = useToast();
  const [modal, setModal] = useState(null);       // null | { category? }
  const [deleting, setDeleting] = useState(null);
  const custom = categories.filter((c) => !c.is_system).length;

  let body;
  if (loading && categories.length === 0) body = <div className="space-y-3" aria-busy="true"><Skeleton className="h-40" /><Skeleton className="h-28" /></div>;
  else if (error && categories.length === 0) body = <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  else {
    body = (
      <div className="space-y-6">
        <Group title="Expense categories" items={expense} onEdit={(c) => setModal({ category: c })} onDelete={setDeleting} />
        <Group title="Income categories" items={income} onEdit={(c) => setModal({ category: c })} onDelete={setDeleting} />
        {custom === 0 && <p className="text-sm text-ink-soft">You haven't added any categories of your own yet. The defaults can't be changed, but you can add as many as you like.</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink">Categories</h2>
          <p className="mt-1 text-sm text-ink-soft">The default categories are always available. Add your own for anything they don't cover.</p>
        </div>
        <Button onClick={() => setModal({})}><Plus className="size-4" aria-hidden="true" />Add category</Button>
      </div>
      {body}

      {modal && (
        <CategoryModal key={modal.category?.id ?? "new"} category={modal.category} onClose={() => setModal(null)}
          onSaved={(saved, wasEdit) => { setModal(null); toast.success(wasEdit ? "Category updated" : "Category added"); reload(); }} />
      )}
      {deleting && (
        <DeleteCategoryDialog category={deleting} alternatives={(deleting.type === "income" ? income : expense).filter((c) => c.id !== deleting.id)} onClose={() => setDeleting(null)}
          onDeleted={() => { setDeleting(null); toast.success("Category deleted"); reload(); }} />
      )}
    </div>
  );
}
