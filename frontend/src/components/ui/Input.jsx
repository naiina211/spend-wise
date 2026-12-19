import { useId, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

export function Input({ label, hideLabel = false, error, hint, id, leading, trailing, className = "", ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  const messageId = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={className}>
      <label htmlFor={inputId} className={hideLabel ? "sr-only" : "mb-1.5 block text-sm font-medium text-ink"}>{label}</label>
      <div className="relative">
        {leading && <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-ink-faint">{leading}</div>}
        <input id={inputId} aria-invalid={error ? true : undefined} aria-describedby={messageId}
          className={`h-10 w-full rounded-lg border bg-surface px-3 text-sm text-ink placeholder:text-ink-faint transition-colors hover:border-ink-faint focus:border-brand-500 ${error ? "border-danger" : "border-line-strong"} ${trailing ? "pr-10" : ""} ${leading ? "pl-9" : ""}`}
          {...props} />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>}
      </div>
      {error ? <p id={messageId} className="mt-1.5 text-[13px] text-danger">{error}</p>
        : hint ? <p id={messageId} className="mt-1.5 text-[13px] text-ink-faint">{hint}</p> : null}
    </div>
  );
}

export function PasswordInput(props) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <Input {...props} type={visible ? "text" : "password"}
      trailing={
        <button type="button" onClick={() => setVisible((v) => !v)} aria-pressed={visible}
          aria-label={visible ? "Hide password" : "Show password"}
          className="grid size-8 place-items-center rounded-md text-ink-faint hover:bg-surface-muted hover:text-ink">
          <Icon className="size-4" aria-hidden="true" />
        </button>
      } />
  );
}
