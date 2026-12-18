import { api, csrfHeaders, ensureCsrfCookie, refreshSession } from "./client";
import { tokenStore } from "./tokenStore";

export async function login({ email, password }) {
  const { data } = await api.post("/auth/login/", { email, password });
  tokenStore.set(data.access);
  return data.user;
}

export async function register(payload) {
  const { data } = await api.post("/auth/register/", payload);
  tokenStore.set(data.access);
  return data.user;
}

export async function logout() {
  try {
    await ensureCsrfCookie();
    await api.post("/auth/logout/", null, { headers: csrfHeaders() });
  } finally {
    tokenStore.clear(); // whatever the server said, this browser is signed out
  }
}

export const fetchMe = async () => (await api.get("/auth/me/")).data;
export const updateMe = async (patch) => (await api.patch("/auth/me/", patch)).data;

export async function changePassword({ oldPassword, newPassword }) {
  const { data } = await api.post("/auth/change-password/", { old_password: oldPassword, new_password: newPassword });
  tokenStore.set(data.access); // the server signs out other devices and issues this one fresh tokens
}

/** Called once on page load: trade the refresh cookie for an access token, then load the user. */
export async function restoreSession() {
  await refreshSession();
  return fetchMe();
}
