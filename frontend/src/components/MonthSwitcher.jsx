import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { formatMonth } from "@/utils/format";
import { shiftMonth } from "@/utils/dates";

const arrow = "grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";

export function MonthSwitcher({ month, thisMonth, onChange }) {
  return (
    <div role="group" aria-label="Month" className="flex items-center gap-1">
      <button type="button" className={arrow} aria-label="Previous month" disabled={month <= "2000-01"} onClick={() => onChange(shiftMonth(month, -1))}>
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <span className="min-w-[8.5rem] text-center text-sm font-semibold text-ink" aria-live="polite">{formatMonth(month)}</span>
      <button type="button" className={arrow} aria-label="Next month" disabled={month >= "2100-12"} onClick={() => onChange(shiftMonth(month, 1))}>
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
      {month !== thisMonth && <Button variant="ghost" size="sm" onClick={() => onChange(thisMonth)}>This month</Button>}
    </div>
  );
}
