const DAY = 86_400_000;

export const daysBetween = (fromIso, toIso) => Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY);

/** "today", "tomorrow", "in 12 days", "3 days ago" */
export function dueLabel(dueIso, todayIso) {
  const days = daysBetween(todayIso, dueIso);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
