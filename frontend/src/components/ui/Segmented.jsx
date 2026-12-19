/** A row of mutually exclusive choices built on real radio inputs, so the keyboard works for free. */
export function Segmented({ legend, hideLegend = false, name, value, onChange, options, className = "" }) {
  return (
    <fieldset className={className}>
      <legend className={hideLegend ? "sr-only" : "mb-1.5 text-sm font-medium text-ink"}>{legend}</legend>
      <div className="inline-flex rounded-lg border border-line-strong bg-surface-muted p-0.5">
        {options.map((o) => (
          <label key={o.value} className="relative">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="peer sr-only" />
            <span className="flex h-8 cursor-pointer items-center rounded-md px-3.5 text-[13px] font-medium text-ink-soft transition-colors hover:text-ink peer-checked:bg-surface peer-checked:text-ink peer-checked:shadow-card peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
