import { api } from "./client";

export const listGoals = async (params, { signal } = {}) => (await api.get("/goals/", { params, signal })).data;
export const fetchGoalsSummary = async ({ signal } = {}) => (await api.get("/goals/summary/", { signal })).data;
export const createGoal = async (body) => (await api.post("/goals/", body)).data;
export const updateGoal = async (id, body) => (await api.patch(`/goals/${id}/`, body)).data;
export const deleteGoal = async (id) => { await api.delete(`/goals/${id}/`); };
export const listContributions = async (goalId, params, { signal } = {}) => (await api.get(`/goals/${goalId}/contributions/`, { params, signal })).data;
/** Returns { contribution, goal }: the goal comes back with its new progress. */
export const addContribution = async (goalId, body) => (await api.post(`/goals/${goalId}/contributions/`, body)).data;
/** Returns the goal with its new progress. */
export const deleteContribution = async (goalId, id) => (await api.delete(`/goals/${goalId}/contributions/${id}/`)).data;
