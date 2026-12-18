import { api } from "./client";

export const fetchDashboard = async ({ signal } = {}) => (await api.get("/dashboard/summary/", { signal })).data;
export const fetchUnreadCount = async ({ signal } = {}) => (await api.get("/notifications/unread-count/", { signal })).data.count;
