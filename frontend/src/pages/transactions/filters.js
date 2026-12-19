import { PAYMENT_METHODS } from "@/utils/constants";

export const PAGE_SIZE = 20;
export const SORTS = [
  { value: "-date", label: "Newest first" },
  { value: "date", label: "Oldest first" },
  { value: "-amount", label: "Largest amount" },
  { value: "amount", label: "Smallest amount" },
];

// The filters live in the address bar (?type=expense&page=2), so a filtered view can be bookmarked, shared,
// and the back button works. Anything invalid in the URL quietly falls back to its default.
const DEFAULTS = { q: "", type: "", category: "", method: "", from: "", to: "", sort: "-date", page: 1 };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseFilters(params) {
  const get = (key) => params.get(key) ?? "";
  const page = Number(get("page"));
  return {
    q: get("q").slice(0, 100),
    type: ["income", "expense"].includes(get("type")) ? get("type") : "",
    category: /^\d+$/.test(get("category")) ? get("category") : "",
    method: PAYMENT_METHODS.some((m) => m.value === get("method")) ? get("method") : "",
    from: ISO_DATE.test(get("from")) ? get("from") : "",
    to: ISO_DATE.test(get("to")) ? get("to") : "",
    sort: SORTS.some((s) => s.value === get("sort")) ? get("sort") : DEFAULTS.sort,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

export function toSearchParams(filters) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => { if (value !== DEFAULTS[key]) params.set(key, String(value)); });
  return params;
}

/** The API's names for the same filters. `paged: false` is for the CSV export (all rows, not one page). */
export function toApiParams(filters, { paged = true } = {}) {
  const p = { ordering: filters.sort };
  if (filters.q) p.search = filters.q;
  if (filters.type) p.type = filters.type;
  if (filters.category) p.category = filters.category;
  if (filters.method) p.payment_method = filters.method;
  if (filters.from) p.date_from = filters.from;
  if (filters.to) p.date_to = filters.to;
  if (paged && filters.page > 1) p.page = filters.page;
  return p;
}

export const hasActiveFilters = (f) => Boolean(f.q || f.type || f.category || f.method || f.from || f.to);
