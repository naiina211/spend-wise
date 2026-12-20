/** Rows for the planned-vs-spent chart. The numbers are only used to draw bars; the exact amounts stay
 *  as the API's strings and are what the tooltip shows. */
export const toChartData = (categories) => categories.map((c) => ({
  name: c.category.name, planned: Number(c.amount), spent: Number(c.spent),
  plannedLabel: c.amount, spentLabel: c.spent, status: c.status,
}));

export const SPENT_COLOR = { ok: "#10b981", warning: "#f59e0b", exceeded: "#f43f5e" };
export const PLANNED_COLOR = "#94a3b8";
