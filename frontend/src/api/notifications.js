import { api } from "./client";

export const listNotifications = async (params, { signal } = {}) => (await api.get("/notifications/", { params, signal })).data;
export const markNotificationRead = async (id) => (await api.post(`/notifications/${id}/read/`)).data;
export const markAllNotificationsRead = async () => (await api.post("/notifications/read-all/")).data;
