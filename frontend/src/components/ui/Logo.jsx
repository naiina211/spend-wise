export function Logo({ className = "", showName = true, inverted = false }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill={inverted ? "#ffffff" : "#4f46e5"} />
        <path d="M7 21.5 12.5 15l4 3.5L25 9.5" fill="none" stroke={inverted ? "#4338ca" : "#fff"} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="25" cy="9.5" r="2" fill={inverted ? "#4338ca" : "#fff"} />
      </svg>
      {showName && <span className={`text-[17px] font-semibold tracking-tight ${inverted ? "text-white" : "text-ink"}`}>SpendWise</span>}
    </span>
  );
}
