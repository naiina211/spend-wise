import { Pause, Pencil, Play, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { frequencyLabel } from "@/utils/constants";
import { dueLabel } from "@/utils/due";
import { formatDate, formatMoney } from "@/utils/format";

const STATUS = { active: { tone: "positive", label: "Active" }, paused: { tone: "warning", label: "Paused" }, completed: { tone: "neutral", label: "Ended" } };
const iconButton = "grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-ink";

export function RuleRow({ rule, currency, today, busy, onToggle, onEdit, onDelete }) {
  const income = rule.type === "income";
  const status = STATUS[rule.status];
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate text-sm font-medium text-ink">{rule.description}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: rule.category_detail.color }} aria-hidden="true" />{rule.category_detail.name}
          </span>
          <span aria-hidden="true">·</span><span>{frequencyLabel(rule.frequency)}</span>
          {rule.end_date && <><span aria-hidden="true">·</span><span>until {formatDate(rule.end_date)}</span></>}
        </p>
      </div>

      <p className="basis-40 text-[13px] text-ink-soft">
        {rule.status === "active" ? <>Next {formatDate(rule.next_due_date)}<span className="block text-ink-faint">{dueLabel(rule.next_due_date, today)}</span></>
          : rule.status === "paused" ? <>Paused<span className="block text-ink-faint">No payments are added</span></>
          : <>Ended<span className="block text-ink-faint">Nothing left to add</span></>}
      </p>

      <p className={`figure basis-28 text-right text-sm font-medium ${income ? "text-positive" : "text-ink"}`}>{income ? "+" : "−"}{formatMoney(rule.amount, currency)}</p>
      <Badge tone={status.tone}>{status.label}</Badge>

      <div className="flex items-center gap-1">
        {rule.status !== "completed" && (
          <Button size="sm" variant="secondary" loading={busy} onClick={onToggle} aria-label={`${rule.status === "active" ? "Pause" : "Resume"} ${rule.description}`}>
            {rule.status === "active" ? <><Pause className="size-3.5" aria-hidden="true" />Pause</> : <><Play className="size-3.5" aria-hidden="true" />Resume</>}
          </Button>
        )}
        <button type="button" className={iconButton} onClick={onEdit} aria-label={`Edit ${rule.description}`}><Pencil className="size-4" aria-hidden="true" /></button>
        <button type="button" className={`${iconButton} hover:text-danger`} onClick={onDelete} aria-label={`Delete ${rule.description}`}><Trash2 className="size-4" aria-hidden="true" /></button>
      </div>
    </li>
  );
}
