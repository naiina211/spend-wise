import { api } from "./client";

export const listCategories = async ({ signal } = {}) => (await api.get("/categories/", { signal })).data;
