import { formatMonthShort, formatShortDate } from "@/utils/format";

// Numbers are only for drawing. Each row keeps the API's exact strings in `raw`, which is what tooltips,
// tables and labels show.
export const COLORS = { income: "#10b981", expenses: "#6366f1", positive: "#10b981", negative: "#f43f5e", line: "#64748b" };

export const incomeExpenseData = (rows) => rows.map((r) => ({ label: formatMonthShort(r.month), income: Number(r.income), expenses: Number(r.expenses), raw: r }));
export const weeklyData = (rows) => rows.map((r) => ({ label: formatShortDate(r.week_start), expenses: Number(r.expenses), income: Number(r.income), raw: r }));
export const savingsData = (rows) => rows.map((r) => ({ label: formatMonthShort(r.month), savings: Number(r.savings), cumulative: Number(r.cumulative_savings), raw: r }));
export const categoryData = (rows) => rows.map((r) => ({ name: r.category.name, value: Number(r.total), color: r.category.color, raw: r }));
