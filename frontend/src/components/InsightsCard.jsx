import { CircleAlert, CircleCheck, Lightbulb, TriangleAlert } from "lucide-react";
import { Card } from "@/components/ui/Card";

const SEVERITY = {
  danger: { icon: CircleAlert, color: "text-danger" },
  warning: { icon: TriangleAlert, color: "text-warning" },
  positive: { icon: CircleCheck, color: "text-positive" },
  info: { icon: Lightbulb, color: "text-ink-faint" },
};

/** The server's rule-based insights, worded by the server from real numbers. */
export function InsightsCard({ insights, title = "What stands out", subtitle, emptyText = "Add a few transactions and we'll point out patterns here." }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {subtitle && <p className="mt-0.5 text-[13px] text-ink-soft">{subtitle}</p>}
      {insights.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">{emptyText}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {insights.map((item) => {
            const { icon: Icon, color } = SEVERITY[item.severity] ?? SEVERITY.info;
            return (
              <li key={item.id} className="flex items-start gap-3">
                <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden="true" />
                <p className="text-sm text-ink">{item.message}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
