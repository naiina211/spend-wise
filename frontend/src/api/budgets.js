import { api } from "./client";

export const fetchBudgetSummary = async (month, { signal } = {}) => (await api.get("/budgets/summary/", { params: { month }, signal })).data;
export const createBudget = async ({ category, month, amount }) => (await api.post("/budgets/", { category, month, amount })).data;
export const updateBudget = async (id, amount) => (await api.patch(`/budgets/${id}/`, { amount })).data;
export const deleteBudget = async (id) => { await api.delete(`/budgets/${id}/`); };
