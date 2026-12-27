import { api } from "./client";

export const listCategories = async ({ signal } = {}) => (await api.get("/categories/", { signal })).data;

export const createCategory = async (body) => (await api.post("/categories/", body)).data;
export const updateCategory = async (id, body) => (await api.patch(`/categories/${id}/`, body)).data;
/** Deleting a category that is in use answers 409 with the counts in error.details; pass reassignTo to move its things first. */
export const deleteCategory = async (id, { reassignTo } = {}) => { await api.delete(`/categories/${id}/`, { params: reassignTo ? { reassign_to: reassignTo } : undefined }); };
