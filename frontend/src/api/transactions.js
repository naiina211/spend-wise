import { api } from "./client";
import { filenameFrom } from "@/utils/download";

export const listTransactions = async (params, { signal } = {}) => (await api.get("/transactions/", { params, signal })).data;
export const createTransaction = async (body) => (await api.post("/transactions/", body)).data;
export const updateTransaction = async (id, body) => (await api.patch(`/transactions/${id}/`, body)).data;
export const deleteTransaction = async (id) => { await api.delete(`/transactions/${id}/`); };

/** CSV of the current filters (everything, not just the visible page). */
export async function exportTransactions(params) {
  const res = await api.get("/transactions/export/", { params, responseType: "blob" });
  return { blob: res.data, filename: filenameFrom(res.headers["content-disposition"], "spendwise-transactions.csv") };
}
