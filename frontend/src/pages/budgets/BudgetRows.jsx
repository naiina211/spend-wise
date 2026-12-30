import { Pencil, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { BUDGET_STATUS } from "@/utils/budget";
import { formatMoney, formatPercent } from "@/utils/format";

const iconButton = "grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-ink";

export function RowActions({ label, onEdit, onDelete }) {
  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" onClick={onEdit} aria-label={`Edit ${label}`} className={iconButton}><Pencil className="size-4" aria-hidden="true" /></button>
      <button type="button" onClick={onDelete} aria-label={`Delete ${label}`} className={`${iconButton} hover:text-danger`}><Trash2 className="size-4" aria-hidden="true" /></button>
    </div>
  );
}

function Remaining({ row, currency }) {
  const over = Number(row.remaining) < 0;
  return <>{over ? `${formatMoney(String(Math.abs(Number(row.remaining))), currency)} over the limit` : `${formatMoney(row.remaining, currency)} left`}</>;
}

/** The big card for the month's overall budget. */
export function OverallBudgetCard({ row, currency, onEdit, onDelete }) {
  const s = BUDGET_STATUS[row.status];
  return (
    <Card className="p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-ink">Overall monthly budget</h2>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <RowActions label="overall monthly budget" onEdit={onEdit} onDelete={onDelete} />
      </div>
      <p className="figure mt-4 text-[32px] font-semibold leading-none text-ink">{formatMoney(row.spent, currency)}</p>
      <p className="mt-1.5 text-sm text-ink-soft">spent of {formatMoney(row.amount, currency)} ({formatPercent(row.percent_used)} used)</p>
      <div className="mt-5"><ProgressBar value={row.percent_used} tone={s.bar} label="Overall monthly budget used" /></div>
      <p className={`mt-3 text-sm ${Number(row.remaining) < 0 ? "text-danger" : "text-ink-soft"}`}><Remaining row={row} currency={currency} /></p>
    </Card>
  );
}

/** One category budget: name, spent of planned, a bar, and how it stands. */
export function CategoryBudgetRow({ row, currency, onEdit, onDelete }) {
  const s = BUDGET_STATUS[row.status];
  const name = row.category.name;
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-3 sm:flex-nowrap">
        <p className="flex min-w-0 flex-1 items-center gap-2.5 text-sm font-medium text-ink">
          <span className="size-2.5 shrink-0 rounded-full" style={{ background: row.category.color }} aria-hidden="true" />
          <span className="truncate">{name}</span>
        </p>
        {/* On phones the amounts drop to their own line, so the category name is never cut short. */}
        <p className="figure text-sm text-ink max-sm:order-last max-sm:w-full"><span className="font-medium">{formatMoney(row.spent, currency)}</span> <span className="text-ink-faint">of {formatMoney(row.amount, currency)}</span></p>
        <RowActions label={`${name} budget`} onEdit={onEdit} onDelete={onDelete} />
      </div>
      <div className="mt-3"><ProgressBar value={row.percent_used} tone={s.bar} label={`${name} budget used`} /></div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <span className={Number(row.remaining) < 0 ? "text-danger" : "text-ink-soft"}><Remaining row={row} currency={currency} /> · {formatPercent(row.percent_used)} used</span>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
    </li>
  );
}
