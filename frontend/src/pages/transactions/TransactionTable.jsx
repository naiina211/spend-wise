import { ChevronDown, ChevronUp, Pencil, Repeat, Trash2 } from "lucide-react";
import { formatDate, formatMoney } from "@/utils/format";
import { paymentLabel } from "@/utils/constants";

function SortHeader({ label, field, sort, onSort, className = "" }) {
  const desc = sort === `-${field}`;
  const asc = sort === field;
  const Icon = asc ? ChevronUp : ChevronDown;
  return (
    <th scope="col" aria-sort={asc ? "ascending" : desc ? "descending" : "none"} className={`px-4 py-2.5 font-medium ${className}`}>
      <button type="button" onClick={() => onSort(desc ? field : `-${field}`)} aria-label={`Sort by ${label.toLowerCase()}`}
        className="inline-flex items-center gap-1 rounded-md hover:text-ink">
        {label}
        <Icon className={`size-3.5 ${asc || desc ? "text-ink" : "text-ink-faint opacity-60"}`} aria-hidden="true" />
      </button>
    </th>
  );
}

const iconButton = "inline-grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-ink";

/** One markup for every screen size: a real <table> on wide screens that reflows into stacked cards on phones. */
export function TransactionTable({ items, currency, sort, onSort, onEdit, onDelete }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Transactions</caption>
      <thead className="max-md:sr-only">
        <tr className="border-b border-line text-left text-[13px] text-ink-soft">
          <SortHeader label="Date" field="date" sort={sort} onSort={onSort} />
          <th scope="col" className="px-4 py-2.5 font-medium">Description</th>
          <th scope="col" className="px-4 py-2.5 font-medium">Category</th>
          <th scope="col" className="px-4 py-2.5 font-medium">Payment</th>
          <SortHeader label="Amount" field="amount" sort={sort} onSort={onSort} className="text-right" />
          <th scope="col" className="px-4 py-2.5"><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {items.map((t) => {
          const income = t.type === "income";
          return (
            <tr key={t.id} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-muted/60 md:table-row md:p-0">
              <td className="col-start-2 row-start-2 text-right text-[13px] text-ink-faint md:table-cell md:whitespace-nowrap md:px-4 md:py-3 md:text-left md:text-sm md:text-ink-soft">
                {formatDate(t.date)}
              </td>
              <td className="col-start-1 row-start-1 min-w-0 md:table-cell md:max-w-[22rem] md:px-4 md:py-3">
                <p className="truncate font-medium text-ink">
                  {t.description}
                  {t.recurring_source && (
                    <span className="ml-1.5 inline-flex align-middle text-ink-faint" title="Added by a recurring rule">
                      <Repeat className="size-3.5" aria-hidden="true" /><span className="sr-only">Recurring</span>
                    </span>
                  )}
                </p>
                {t.notes && <p className="truncate text-[13px] text-ink-faint">{t.notes}</p>}
              </td>
              <td className="col-start-1 row-start-2 md:table-cell md:px-4 md:py-3">
                <span className="inline-flex items-center gap-2 text-[13px] text-ink-soft md:text-sm">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ background: t.category_detail.color }} aria-hidden="true" />
                  {t.category_detail.name}
                </span>
              </td>
              <td className="hidden text-ink-soft md:table-cell md:px-4 md:py-3">{paymentLabel(t.payment_method)}</td>
              <td className={`figure col-start-2 row-start-1 text-right font-medium md:table-cell md:whitespace-nowrap md:px-4 md:py-3 ${income ? "text-positive" : "text-ink"}`}>
                {income ? "+" : "−"}{formatMoney(t.amount, currency)}
              </td>
              <td className="col-span-2 row-start-3 flex justify-end gap-1 md:table-cell md:whitespace-nowrap md:px-4 md:py-2 md:text-right">
                <button type="button" onClick={() => onEdit(t)} aria-label={`Edit ${t.description}`} className={iconButton}><Pencil className="size-4" aria-hidden="true" /></button>
                <button type="button" onClick={() => onDelete(t)} aria-label={`Delete ${t.description}`} className={`${iconButton} hover:text-danger`}><Trash2 className="size-4" aria-hidden="true" /></button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
