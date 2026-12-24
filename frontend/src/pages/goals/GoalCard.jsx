import { History, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ProgressRing } from "@/components/ui/ProgressRing";
import { plural } from "@/utils/due";
import { formatDate, formatMoney } from "@/utils/format";

const iconButton = "grid size-8 place-items-center rounded-lg text-ink-faint hover:bg-surface-muted hover:text-ink";

/** How the goal is doing, in words. Colour only reinforces it. */
export function goalStatus(goal) {
  if (goal.status === "completed") return { badge: { tone: "positive", label: "Reached" }, ring: "positive" };
  if (goal.status === "overdue") return { badge: { tone: "danger", label: "Overdue" }, ring: "danger" };
  if (goal.on_track === false) return { badge: { tone: "warning", label: "Behind schedule" }, ring: "warning" };
  if (goal.on_track === true) return { badge: { tone: "positive", label: "On track" }, ring: "brand" };
  return { badge: { tone: "neutral", label: "No deadline" }, ring: "brand" };
}

function Pace({ goal, currency }) {
  if (goal.status === "completed") return <p className="text-[13px] text-positive">You've reached this goal.</p>;
  if (goal.status === "overdue") {
    return <p className="text-[13px] text-danger">The target date passed {plural(Math.abs(goal.days_left), "day")} ago.</p>;
  }
  if (!goal.target_date) return <p className="text-[13px] text-ink-faint">No target date. Add one to see how much to save each month.</p>;
  return (
    <>
      <p className="text-[13px] text-ink-soft">Target {formatDate(goal.target_date)} · {plural(goal.days_left, "day")} left</p>
      <p className="text-[13px] text-ink-soft">Save {formatMoney(goal.required_monthly, currency)} a month to finish on time.</p>
    </>
  );
}

export function GoalCard({ goal, currency, onAdd, onEdit, onHistory, onDelete }) {
  const { badge, ring } = goalStatus(goal);
  const done = goal.status === "completed";
  return (
    <Card className="flex flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-ink">{goal.name}</h2>
          <Badge tone={badge.tone} className="mt-1.5">{badge.label}</Badge>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button type="button" className={iconButton} onClick={onHistory} aria-label={`Contributions for ${goal.name}`}><History className="size-4" aria-hidden="true" /></button>
          <button type="button" className={iconButton} onClick={onEdit} aria-label={`Edit ${goal.name}`}><Pencil className="size-4" aria-hidden="true" /></button>
          <button type="button" className={`${iconButton} hover:text-danger`} onClick={onDelete} aria-label={`Delete ${goal.name}`}><Trash2 className="size-4" aria-hidden="true" /></button>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-5">
        <ProgressRing value={goal.percent_complete} tone={ring} label={`${goal.name} progress`} />
        <div className="min-w-0">
          <p className="figure text-2xl font-semibold leading-none text-ink">{formatMoney(goal.saved_amount, currency)}</p>
          <p className="mt-1.5 text-[13px] text-ink-soft">saved of {formatMoney(goal.target_amount, currency)}</p>
          {!done && <p className="text-[13px] text-ink-soft">{formatMoney(goal.remaining_amount, currency)} to go</p>}
        </div>
      </div>

      <div className="mt-4 space-y-0.5"><Pace goal={goal} currency={currency} /></div>

      {!done && (
        <div className="mt-5 pt-1">
          <Button variant="secondary" size="sm" onClick={onAdd} aria-label={`Add contribution to ${goal.name}`}><Plus className="size-4" aria-hidden="true" />Add contribution</Button>
        </div>
      )}
    </Card>
  );
}
