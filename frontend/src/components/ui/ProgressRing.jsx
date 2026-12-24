const tones = { brand: "text-brand-600", positive: "text-positive", warning: "text-warning", danger: "text-danger" };

/** A circular progress indicator. The percentage is rounded DOWN, so a ring never reads 100% before a goal
 *  is really complete. The number inside means the same thing as the arc: colour is never the only signal. */
export function ProgressRing({ value, size = 76, stroke = 8, tone = "brand", label }) {
  const pct = Math.max(0, Math.min(100, value ?? 0));
  const shown = Math.floor(pct);
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={shown}
      className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} className="text-surface-muted" />
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={circumference * (1 - pct / 100)} className={`${tones[tone]} transition-[stroke-dashoffset] duration-500`} />
      </svg>
      <span className="figure absolute inset-0 grid place-items-center text-sm font-semibold text-ink">{shown}%</span>
    </div>
  );
}
