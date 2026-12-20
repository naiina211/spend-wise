/** One place that decides how a budget status looks, so the dashboard and the budgets page always agree. */
export const BUDGET_STATUS = {
  ok: { label: "On track", tone: "positive", bar: "positive" },
  warning: { label: "Close to the limit", tone: "warning", bar: "warning" },
  exceeded: { label: "Over budget", tone: "danger", bar: "danger" },
};
