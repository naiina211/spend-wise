import axios from "axios";
import { toApiError, ApiError } from "./errors";
import { tokenStore } from "./tokenStore";

export const api = axios.create({ baseURL: "/api/v1", withCredentials: true, timeout: 20000 });

// ---- session-expiry notifications (the auth context subscribes) ----
const expiredListeners = new Set();
export const onSessionExpired = (fn) => { expiredListeners.add(fn); return () => expiredListeners.delete(fn); };

// ---- CSRF: the refresh/logout endpoints are cookie-authenticated, so Django wants its double-submit token ----
export const getCookie = (name) =>
  document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? null;

export async function ensureCsrfCookie() {
  if (!getCookie("csrftoken")) await api.get("/auth/csrf/");
}
export const csrfHeaders = () => ({ "X-CSRFToken": getCookie("csrftoken") || "" });

// ---- refresh, single-flight: any number of simultaneous callers share ONE request ----
// (Refresh tokens rotate, so two parallel refreshes would make the second one fail and log the user out.)
let inflight = null;

async function postRefresh() {
  const res = await api.post("/auth/refresh/", null, { headers: csrfHeaders() });
  tokenStore.set(res.data.access);
  return res.data.access;
}

async function doRefresh() {
  await ensureCsrfCookie();
  try {
    return await postRefresh();
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {  // CSRF cookie was stale or missing: get a fresh one, retry once
      await api.get("/auth/csrf/");
      return postRefresh();
    }
    throw err;
  }
}

export function refreshSession() {
  if (!inflight) inflight = doRefresh().finally(() => { inflight = null; });
  return inflight;
}

// ---- interceptors ----
const AUTH_PATHS = ["/auth/login/", "/auth/register/", "/auth/refresh/", "/auth/logout/", "/auth/csrf/"];
const isAuthPath = (url = "") => AUTH_PATHS.some((p) => url.includes(p));

api.interceptors.request.use((config) => {
  const token = tokenStore.get();
  if (token && !config.headers.Authorization) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error;
    // An expired access token: refresh once, then replay the original request once.
    if (response?.status === 401 && config && !config._retried && !isAuthPath(config.url)) {
      config._retried = true;
      try {
        await refreshSession();
      } catch {
        tokenStore.clear();
        expiredListeners.forEach((fn) => fn());
        throw toApiError(error);
      }
      config.headers.Authorization = `Bearer ${tokenStore.get()}`;
      return api(config);
    }
    throw toApiError(error);
  },
);
