import { api } from "./client";

export const listRecurring = async (params, { signal } = {}) => (await api.get("/recurring/", { params, signal })).data;
export const createRecurring = async (body) => (await api.post("/recurring/", body)).data;
export const updateRecurring = async (id, body) => (await api.patch(`/recurring/${id}/`, body)).data;
export const deleteRecurring = async (id) => { await api.delete(`/recurring/${id}/`); };
export const pauseRecurring = async (id) => (await api.post(`/recurring/${id}/pause/`)).data;
export const resumeRecurring = async (id) => (await api.post(`/recurring/${id}/resume/`)).data;
