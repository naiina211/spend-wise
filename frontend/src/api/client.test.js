import MockAdapter from "axios-mock-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, onSessionExpired, refreshSession } from "./client";
import { tokenStore } from "./tokenStore";

const envelope = (code, message = "x", details = null) => ({ error: { code, message, details } });
const clearCookie = () => { document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; };
const calls = (mock, method, fragment) => mock.history[method].filter((r) => r.url.includes(fragment));

let mock;
beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc123; path=/"; });
afterEach(() => { mock.restore(); clearCookie(); });

describe("access token", () => {
  it("is sent as a Bearer header", async () => {
    tokenStore.set("t1");
    mock.onGet("/x/").reply((c) => [200, { auth: c.headers.Authorization }]);
    expect((await api.get("/x/")).data.auth).toBe("Bearer t1");
  });
  it("is not sent when there is none", async () => {
    mock.onGet("/x/").reply((c) => [200, { auth: c.headers.Authorization ?? null }]);
    expect((await api.get("/x/")).data.auth).toBeNull();
  });
  it("lives in memory only, never in browser storage", async () => {
    tokenStore.set("secret-token");
    expect(JSON.stringify({ ...localStorage })).not.toContain("secret-token");
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("secret-token");
    expect(document.cookie).not.toContain("secret-token");
  });
});

describe("automatic refresh", () => {
  const protectedData = () => mock.onGet("/data/").reply((c) =>
    c.headers.Authorization === "Bearer new" ? [200, { ok: true }] : [401, envelope("not_authenticated")]);

  it("refreshes on 401 and replays the original request once", async () => {
    tokenStore.set("old");
    protectedData();
    mock.onPost("/auth/refresh/").reply(200, { access: "new" });
    const res = await api.get("/data/");
    expect(res.data.ok).toBe(true);
    expect(tokenStore.get()).toBe("new");
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(1);
    expect(calls(mock, "get", "/data/")).toHaveLength(2);
  });

  it("shares ONE refresh between simultaneous requests (tokens rotate, so a second refresh would fail)", async () => {
    tokenStore.set("old");
    protectedData();
    mock.onPost("/auth/refresh/").reply(() => new Promise((resolve) => setTimeout(() => resolve([200, { access: "new" }]), 25)));
    const results = await Promise.all([api.get("/data/"), api.get("/data/"), api.get("/data/")]);
    expect(results.every((r) => r.data.ok)).toBe(true);
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(1);
  });

  it("allows a fresh refresh later once the first has finished", async () => {
    mock.onPost("/auth/refresh/").reply(200, { access: "a" });
    await refreshSession();
    await refreshSession();
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(2);
  });

  it("signs the user out when the refresh fails", async () => {
    tokenStore.set("old");
    protectedData();
    mock.onPost("/auth/refresh/").reply(401, envelope("invalid_token"));
    const expired = vi.fn();
    const off = onSessionExpired(expired);
    await expect(api.get("/data/")).rejects.toMatchObject({ name: "ApiError", status: 401 });
    expect(expired).toHaveBeenCalledTimes(1);
    expect(tokenStore.get()).toBeNull();
    off();
  });

  it("does not loop: a request that is still 401 after a good refresh just fails", async () => {
    tokenStore.set("old");
    mock.onGet("/data/").reply(401, envelope("not_authenticated"));
    mock.onPost("/auth/refresh/").reply(200, { access: "new" });
    await expect(api.get("/data/")).rejects.toMatchObject({ status: 401 });
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(1);
    expect(calls(mock, "get", "/data/")).toHaveLength(2);
  });

  it("does not try to refresh when a login attempt fails", async () => {
    mock.onPost("/auth/login/").reply(401, envelope("invalid_credentials", "Invalid email or password."));
    await expect(api.post("/auth/login/", {})).rejects.toMatchObject({ code: "invalid_credentials" });
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(0);
  });
});

describe("CSRF for the cookie-authenticated refresh", () => {
  it("sends the CSRF token from the cookie as X-CSRFToken", async () => {
    mock.onPost("/auth/refresh/").reply(200, { access: "n" });
    await refreshSession();
    expect(calls(mock, "post", "/auth/refresh/")[0].headers["X-CSRFToken"]).toBe("abc123");
  });

  it("fetches a CSRF cookie first when the browser has none", async () => {
    clearCookie();
    mock.onGet("/auth/csrf/").reply(() => { document.cookie = "csrftoken=fresh; path=/"; return [204]; });
    mock.onPost("/auth/refresh/").reply(200, { access: "n" });
    await refreshSession();
    expect(calls(mock, "get", "/auth/csrf/")).toHaveLength(1);
    expect(calls(mock, "post", "/auth/refresh/")[0].headers["X-CSRFToken"]).toBe("fresh");
  });

  it("recovers from a stale CSRF token: 403, new cookie, retry once", async () => {
    mock.onPost("/auth/refresh/").replyOnce(403, envelope("permission_denied", "CSRF check failed"))
      .onPost("/auth/refresh/").reply(200, { access: "n" });
    mock.onGet("/auth/csrf/").reply(() => { document.cookie = "csrftoken=renewed; path=/"; return [204]; });
    await refreshSession();
    expect(tokenStore.get()).toBe("n");
    expect(calls(mock, "post", "/auth/refresh/")).toHaveLength(2);
    expect(calls(mock, "post", "/auth/refresh/")[1].headers["X-CSRFToken"]).toBe("renewed");
  });
});

describe("error handling", () => {
  it("turns failures into ApiErrors", async () => {
    mock.onGet("/boom/").reply(500, "<html>stack trace</html>");
    await expect(api.get("/boom/")).rejects.toMatchObject({ name: "ApiError", status: 500, message: expect.not.stringContaining("stack") });
    mock.onGet("/offline/").networkError();
    await expect(api.get("/offline/")).rejects.toMatchObject({ code: "network_error" });
  });
});
