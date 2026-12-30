import { formatMonthShort, formatShortDate } from "@/utils/format";

// Numbers are only for drawing. Each row keeps the API's exact strings in `raw`, which is what tooltips,
// tables and labels show.
export const COLORS = { income: "#10b981", expenses: "#6366f1", positive: "#10b981", negative: "#f43f5e", line: "#64748b", backtest: "#d97706" };

export const incomeExpenseData = (rows) => rows.map((r) => ({ label: formatMonthShort(r.month), income: Number(r.income), expenses: Number(r.expenses), raw: r }));
export const weeklyData = (rows) => rows.map((r) => ({ label: formatShortDate(r.week_start), expenses: Number(r.expenses), income: Number(r.income), raw: r }));
export const savingsData = (rows) => rows.map((r) => ({ label: formatMonthShort(r.month), savings: Number(r.savings), cumulative: Number(r.cumulative_savings), raw: r }));
export const categoryData = (rows) => rows.map((r) => ({ name: r.category.name, value: Number(r.total), color: r.category.color, raw: r }));

/** Past months, then the month being estimated. `spread` is how far the range reaches below and above the estimate. */
export const predictionData = (d) => [
  ...d.history.map((h) => ({ label: formatMonthShort(h.month), value: Number(h.actual), backtest: h.predicted === null ? null : Number(h.predicted), isForecast: false, raw: h })),
  { label: formatMonthShort(d.target_month), value: Number(d.predicted_expenses), backtest: null, isForecast: true,
    spread: [Number(d.predicted_expenses) - Number(d.range.low), Number(d.range.high) - Number(d.predicted_expenses)],
    raw: { month: d.target_month, estimate: d.predicted_expenses, low: d.range.low, high: d.range.high } },
];
