import { useId } from "react";

export function Textarea({ label, error, hint, id, className = "", ...props }) {
  const autoId = useId();
  const fieldId = id || autoId;
  const messageId = error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={fieldId} className="mb-1.5 block text-sm font-medium text-ink">{label}</label>
      <textarea id={fieldId} rows={3} aria-invalid={error ? true : undefined} aria-describedby={messageId}
        className={`w-full resize-y rounded-lg border bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-ink-faint focus:border-brand-500 ${error ? "border-danger" : "border-line-strong"}`} {...props} />
      {error ? <p id={messageId} className="mt-1.5 text-[13px] text-danger">{error}</p>
        : hint ? <p id={messageId} className="mt-1.5 text-[13px] text-ink-faint">{hint}</p> : null}
    </div>
  );
}
