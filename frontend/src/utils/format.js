// The API sends money as strings ("1350.00") so nothing is lost to floating point. These helpers only
// format for display. Never add or compare money as JS numbers; ask the API to do the arithmetic.
const defaultLocale = () => (typeof navigator !== "undefined" && navigator.language) || "en-US";

export function formatMoney(value, currency = "USD", { locale = defaultLocale(), signed = false, whole = false } = {}) {
  const n = Number(value);
  if (value === null || value === undefined || Number.isNaN(n)) return "–";
  return new Intl.NumberFormat(locale, { style: "currency", currency, signDisplay: signed ? "exceptZero" : "auto", ...(whole && { maximumFractionDigits: 0 }) }).format(n);
}

export function formatPercent(value, { signed = false } = {}) {
  if (value === null || value === undefined) return "–";
  const text = `${Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
  if (value < 0) return `−${text}`;          // overspending is a real negative savings rate
  return signed && value > 0 ? `+${text}` : text;
}

const utc = { timeZone: "UTC" };  // ISO dates have no time; formatting them in UTC avoids off-by-one days
export const formatDate = (iso, locale = defaultLocale()) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", ...utc });
export const formatMonth = (ym, locale = defaultLocale()) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric", ...utc });

export const formatShortDate = (iso, locale = defaultLocale()) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", ...utc });
export const formatMonthShort = (ym, locale = defaultLocale()) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(locale, { month: "short", year: "2-digit", ...utc });

export const formatMonthName = (ym, locale = defaultLocale()) =>
  new Date(`${ym}-01T00:00:00Z`).toLocaleDateString(locale, { month: "long", ...utc });

export const initials = (user) => {
  const letters = `${user?.first_name?.[0] ?? ""}${user?.last_name?.[0] ?? ""}`;
  return (letters || user?.email?.[0] || "?").toUpperCase();
};
export const displayName = (user) => [user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.email || "";
