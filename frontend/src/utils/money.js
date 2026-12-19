/** Checks what the user typed in an amount box. Returns an error message, or "" when it is fine.
 *  The text itself is sent to the API unchanged: it is a string end to end, never a JS number. */
export function validateAmount(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return "Enter an amount.";
  if (text.includes(",")) return "Use a dot for decimals, like 12.50, and leave out thousands separators.";
  if (!/^\d+(\.\d+)?$/.test(text)) return "Enter a number, like 12.50.";
  if (/\.\d{3,}/.test(text)) return "Use at most 2 decimal places.";
  if (Number(text) <= 0) return "The amount must be greater than zero.";
  if (text.split(".")[0].replace(/^0+(?=\d)/, "").length > 10) return "That amount is too large.";
  return "";
}

export function currencySymbol(currency = "USD", locale = (typeof navigator !== "undefined" && navigator.language) || "en-US") {
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}
