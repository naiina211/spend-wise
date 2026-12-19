import { useId } from "react";
import { ChevronDown } from "lucide-react";

export function Select({ label, hideLabel = false, error, id, className = "", children, ...props }) {
  const autoId = useId();
  const selectId = id || autoId;
  return (
    <div className={className}>
      <label htmlFor={selectId} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium text-ink"}>{label}</label>
      <div className="relative">
        <select id={selectId} aria-invalid={error ? true : undefined} aria-describedby={error ? `${selectId}-error` : undefined}
          className={`h-10 w-full appearance-none rounded-lg border bg-surface pl-3 pr-9 text-sm text-ink transition-colors hover:border-ink-faint focus:border-brand-500 ${error ? "border-danger" : "border-line-strong"}`} {...props}>
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint" aria-hidden="true" />
      </div>
      {error && <p id={`${selectId}-error`} className="mt-1.5 text-[13px] text-danger">{error}</p>}
    </div>
  );
}
