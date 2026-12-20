/** Today's date as YYYY-MM-DD in the given timezone (the user's, not the browser's: they can differ). */
export function todayIn(timeZone = "UTC", now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** "2026-03" in the given timezone: the user's current month. */
export const currentMonth = (timeZone = "UTC", now = new Date()) => todayIn(timeZone, now).slice(0, 7);

/** Move a "YYYY-MM" month forwards or backwards. */
export function shiftMonth(ym, delta) {
  const [year, month] = ym.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** The calendar date (YYYY-MM-DD) of an ISO timestamp as seen in the given timezone. */
export const dateInTimezone = (iso, timeZone = "UTC") => todayIn(timeZone, new Date(iso));
