/** Today's date as YYYY-MM-DD in the given timezone (the user's, not the browser's: they can differ). */
export function todayIn(timeZone = "UTC", now = new Date()) {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}
