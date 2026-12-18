const tones = { brand: "bg-brand-600", positive: "bg-positive", warning: "bg-warning", danger: "bg-danger" };

/** value is 0-100. Colour is never the only signal: pair it with text (a label or percentage) next to the bar. */
export function ProgressBar({ value, tone = "brand", label }) {
  const pct = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      className="h-2 overflow-hidden rounded-full bg-surface-muted">
      <div className={`h-full rounded-full transition-[width] duration-500 ${tones[tone]}`} style={{ width: `${pct}%` }} />
    </div>
  );
}
