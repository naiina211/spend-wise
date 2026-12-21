import { shiftMonth } from "@/utils/dates";

export const PRESETS = [
  { value: "3m", label: "3 months" },
  { value: "6m", label: "6 months" },
  { value: "12m", label: "12 months" },
  { value: "ytd", label: "This year" },
  { value: "custom", label: "Custom" },
];
export const DEFAULT_PRESET = "6m";
export const MAX_RANGE_DAYS = 1830;   // the API refuses anything longer than about 5 years
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 86_400_000;

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const isRealDate = (s) => ISO_DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** The first of the month N-1 months back through today: "6 months" means this month and the 5 before it. */
export function presetRange(preset, today) {
  const thisMonth = today.slice(0, 7);
  if (preset === "ytd") return { from: `${today.slice(0, 4)}-01-01`, to: today };
  const months = { "3m": 3, "6m": 6, "12m": 12 }[preset] ?? 6;
  return { from: `${shiftMonth(thisMonth, -(months - 1))}-01`, to: today };
}

export function validateCustom(from, to) {
  if (!isRealDate(from) || !isRealDate(to)) return "Choose both a start and an end date.";
  if (from > to) return "The start date must be on or before the end date.";
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return "Choose a period of 5 years or less.";
  return "";
}

/** Read the range from the address bar. Anything invalid quietly becomes the default. */
export function parseRange(params, today) {
  const requested = params.get("range");
  if (requested === "custom") {
    const from = params.get("from") ?? "", to = params.get("to") ?? "";
    if (!validateCustom(from, to)) return { preset: "custom", from, to };
  } else if (PRESETS.some((p) => p.value === requested && p.value !== "custom")) {
    return { preset: requested, ...presetRange(requested, today) };
  }
  return { preset: DEFAULT_PRESET, ...presetRange(DEFAULT_PRESET, today) };
}

export function rangeToParams({ preset, from, to }) {
  if (preset === "custom") return { range: "custom", from, to };
  return preset === DEFAULT_PRESET ? {} : { range: preset };
}
