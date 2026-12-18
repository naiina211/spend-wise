import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";

const tones = {
  error: { box: "border-danger/30 bg-danger-soft text-danger", icon: CircleAlert, role: "alert" },
  warning: { box: "border-warning/30 bg-warning-soft text-warning", icon: TriangleAlert, role: "status" },
  success: { box: "border-positive/30 bg-positive-soft text-positive", icon: CircleCheck, role: "status" },
  info: { box: "border-line bg-surface-muted text-ink-soft", icon: Info, role: "status" },
};

export function Alert({ tone = "info", children, action, className = "" }) {
  const { box, icon: Icon, role } = tones[tone];
  return (
    <div role={role} className={`flex items-start gap-3 rounded-lg border px-3.5 py-3 text-sm ${box} ${className}`}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}
