import { api } from "./client";
import { filenameFrom } from "@/utils/download";

const rangeParams = ({ from, to }) => ({ date_from: from, date_to: to });
const get = async (path, params, signal) => (await api.get(path, { params, signal })).data;

export const fetchIncomeVsExpense = (range, { signal } = {}) => get("/analytics/income-vs-expense/", rangeParams(range), signal);
export const fetchCategoryBreakdown = (range, { signal } = {}) => get("/analytics/category-breakdown/", { ...rangeParams(range), type: "expense" }, signal);
export const fetchWeeklyTrend = (range, { signal } = {}) => get("/analytics/weekly-trend/", rangeParams(range), signal);
export const fetchMonthlyComparison = (range, { signal } = {}) => get("/analytics/monthly-comparison/", rangeParams(range), signal);
export const fetchSavingsTrend = (range, { signal } = {}) => get("/analytics/savings-trend/", rangeParams(range), signal);
export const fetchPrediction = ({ signal } = {}) => get("/analytics/prediction/", undefined, signal);
export const fetchInsights = (month, { signal } = {}) => get("/insights/", { month }, signal);

export async function exportReport(range) {
  const res = await api.get("/analytics/report/export/", { params: rangeParams(range), responseType: "blob" });
  return { blob: res.data, filename: filenameFrom(res.headers["content-disposition"], "spendwise-report.csv") };
}
