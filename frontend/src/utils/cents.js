// Adding up money without floating point: "1234.56" becomes the whole number 123456 (cents) as a BigInt,
// so sums of any size are exact. The API sends money as 2-decimal strings.
export function toCents(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? "").trim());
  if (!match) return 0n;
  const cents = BigInt(match[2]) * 100n + BigInt(((match[3] ?? "") + "00").slice(0, 2));
  return match[1] ? -cents : cents;
}

export const sumCents = (values) => values.reduce((total, v) => total + toCents(v), 0n);

export function fromCents(cents) {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  return `${negative ? "-" : ""}${abs / 100n}.${String(abs % 100n).padStart(2, "0")}`;
}

/** part as a percentage of whole (both in cents), rounded half away from zero to 1 decimal, using only
 *  whole-number maths. Matches the backend's rounding, so the page never disagrees with itself. */
export function percentOf(part, whole) {
  if (whole === 0n) return null;
  const sign = (part < 0n) !== (whole < 0n) ? -1n : 1n;
  const p = part < 0n ? -part : part;
  const w = whole < 0n ? -whole : whole;
  return Number(sign * ((p * 2000n + w) / (2n * w))) / 10;
}
