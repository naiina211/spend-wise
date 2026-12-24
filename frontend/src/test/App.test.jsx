import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MockAdapter from "axios-mock-adapter";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { tokenStore } from "@/api/tokenStore";
import App from "@/App";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const DASHBOARD = {
  month: "2026-03", currency: "USD", income: "6000.00", expenses: "2500.00", balance: "3500.00", savings_percent: 58.3,
  budget: { overall: { budget_id: 1, amount: "3000.00", spent: "2500.00", remaining: "500.00", percent_used: 83.3, status: "warning" }, categories_at_risk: 1, categories_exceeded: 0 },
  comparison: { previous_month: "2026-02", income: { current: "6000.00", previous: "5000.00", change_percent: 20.0 }, expenses: { current: "2500.00", previous: "1900.00", change_percent: 31.6 } },
  top_categories: [], recent_transactions: [{ id: 1 }],
  insights: [{ id: "budget:overall", type: "budget", severity: "warning", message: "You have spent 83.3% of your monthly budget." }],
};

let mock;
const renderApp = (path = "/") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);

/** A signed-in server by default; each test overrides what it needs. */
function server({ session = true } = {}) {
  if (session) mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  else mock.onPost("/auth/refresh/").reply(401, envelope("not_authenticated", "No active session."));
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/dashboard/summary/").reply(200, DASHBOARD);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 3 });
  mock.onGet("/auth/csrf/").reply(204);
  mock.onPost("/auth/logout/").reply(204);
}

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; });

describe("route protection", () => {
  it("sends visitors without a session to the sign-in page", async () => {
    server({ session: false });
    renderApp("/");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("restores the session from the refresh cookie and shows the dashboard", async () => {
    server();
    renderApp("/");
    expect(await screen.findByText("$6,000.00")).toBeInTheDocument();
    expect(screen.getAllByText("$2,500.00")).toHaveLength(2);          // the Spending card and the budget card
    expect(screen.getByText("$3,500.00")).toBeInTheDocument();
    expect(screen.getByText("58.3%")).toBeInTheDocument();
    expect(screen.getByText("+20% vs February")).toBeInTheDocument();
    expect(screen.getByText("+31.6% vs February")).toBeInTheDocument();
    expect(screen.getByText("You have spent 83.3% of your monthly budget.")).toBeInTheDocument();
    expect(screen.getByText("Close to the limit")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Monthly budget used" })).toHaveAttribute("aria-valuenow", "83");
    expect(tokenStore.get()).toBe("A1");
  });

  it("takes you to the page you wanted after you sign in", async () => {
    server({ session: false });
    mock.onPost("/auth/login/").reply(200, { access: "A2", user: USER });
    mock.onGet("/categories/").reply(200, []);
    mock.onGet("/notifications/").reply(200, { count: 0, next: null, previous: null, results: [] });
    renderApp("/notifications");
    await userEvent.type(await screen.findByLabelText("Email"), "jane@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "S3cure-pass-123!");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();       // landed on the page that was asked for, not the dashboard
  });

  it("keeps signed-in users away from the sign-in page", async () => {
    server();
    renderApp("/login");
    expect(await screen.findByText("$6,000.00")).toBeInTheDocument();
  });

  it("shows a friendly page for unknown addresses inside the app", async () => {
    server();
    renderApp("/nope");
    expect(await screen.findByText("We can't find that page")).toBeInTheDocument();
  });
});

describe("sign in", () => {
  beforeEach(() => server({ session: false }));
  const fill = async (email, password) => {
    await screen.findByRole("heading", { name: "Sign in" });          // the page is lazy-loaded: wait for it
    if (email) await userEvent.type(await screen.findByLabelText("Email"), email);
    if (password) await userEvent.type(screen.getByLabelText("Password"), password);
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  };

  it("checks the form before bothering the server", async () => {
    renderApp("/login");
    await fill("", "");
    expect(await screen.findByText("Enter the email address you signed up with.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(mock.history.post.filter((r) => r.url.includes("/auth/login/"))).toHaveLength(0);
  });

  it("explains wrong credentials in plain words", async () => {
    mock.onPost("/auth/login/").reply(401, envelope("invalid_credentials", "Invalid email or password."));
    renderApp("/login");
    await fill("jane@example.com", "wrong");
    expect(await screen.findByRole("alert")).toHaveTextContent("That email and password don't match. Check them and try again.");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeEnabled();    // can try again
  });

  it("tells you when you are rate limited", async () => {
    mock.onPost("/auth/login/").reply(429, envelope("throttled", "Request was throttled."));
    renderApp("/login");
    await fill("jane@example.com", "x");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts");
  });

  it("can show and hide the password", async () => {
    renderApp("/login");
    const field = await screen.findByLabelText("Password");
    expect(field).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(field).toHaveAttribute("type", "text");
    await userEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(field).toHaveAttribute("type", "password");
  });
});

describe("register", () => {
  beforeEach(() => server({ session: false }));

  it("puts the server's validation messages next to the right fields", async () => {
    mock.onPost("/auth/register/").reply(400, envelope("validation_error", "Invalid input.", {
      email: ["A user with this email already exists."], password: ["This password is too common."] }));
    renderApp("/register");
    await userEvent.type(await screen.findByLabelText("Email"), "jane@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "password123");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("A user with this email already exists.")).toBeInTheDocument();
    expect(screen.getByText("This password is too common.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("requires a password of at least 8 characters before submitting", async () => {
    renderApp("/register");
    await userEvent.type(await screen.findByLabelText("Email"), "jane@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("Use at least 8 characters.")).toBeInTheDocument();
    expect(mock.history.post.filter((r) => r.url.includes("/auth/register/"))).toHaveLength(0);
  });

  it("signs you in and sends you to the dashboard after registering", async () => {
    mock.onPost("/auth/register/").reply(201, { access: "A3", user: USER });
    renderApp("/register");
    await userEvent.type(await screen.findByLabelText("Email"), "jane@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "S3cure-pass-123!");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("$6,000.00")).toBeInTheDocument();
  });
});

describe("app shell", () => {
  it("lists all eight sections, with the unread count on notifications", async () => {
    server();
    renderApp("/");
    await screen.findByText("$6,000.00");
    const nav = screen.getByRole("navigation", { name: "Main" });
    const names = within(nav).getAllByRole("link").map((a) => a.textContent.replace(/\d+$/, ""));
    expect(names).toEqual(["Dashboard", "Transactions", "Budgets", "Analytics", "Savings goals", "Recurring payments", "Notifications", "Settings"]);
    expect(await within(nav).findByRole("link", { name: "Notifications, 3 unread" })).toBeInTheDocument();
    expect(within(nav).getByRole("link", { name: "Dashboard" })).toHaveAttribute("aria-current", "page");
  });

  it("signs out from the account menu", async () => {
    server();
    renderApp("/");
    await screen.findByText("$6,000.00");
    await userEvent.click(screen.getByRole("button", { name: /Account menu for Jane Doe/ }));
    expect(screen.getByText("jane@example.com")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: /Sign out/ }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(tokenStore.get()).toBeNull();
    expect(mock.history.post.filter((r) => r.url.includes("/auth/logout/"))).toHaveLength(1);
  });

  it("closes the account menu with Escape", async () => {
    server();
    renderApp("/");
    await screen.findByText("$6,000.00");
    await userEvent.click(screen.getByRole("button", { name: /Account menu/ }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("cycles light, dark and system themes and remembers the choice", async () => {
    server();
    renderApp("/");
    await screen.findByText("$6,000.00");
    const toggle = () => screen.getByRole("button", { name: /theme/i });
    await userEvent.click(toggle());                                   // system -> light
    await userEvent.click(toggle());                                   // light -> dark
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem("spendwise-theme")).toBe("dark");
    await userEvent.click(toggle());                                   // dark -> system (matchMedia says light)
    expect(document.documentElement).not.toHaveClass("dark");
  });

  it("returns to sign-in with an explanation when the session dies mid-use", async () => {
    server();
    renderApp("/");
    await screen.findByText("$6,000.00");
    mock.onGet("/notifications/unread-count/").reply(401, envelope("not_authenticated", "x"));
    mock.onPost("/auth/refresh/").reply(401, envelope("invalid_token", "Session expired."));
    window.dispatchEvent(new Event("focus"));                          // the badge refreshes, finds the session dead
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("Your session expired. Sign in again to continue.")).toBeInTheDocument();
  });
});

describe("dashboard states", () => {
  it("shows an error with a way to retry, then recovers", async () => {
    mock.onGet("/dashboard/summary/").replyOnce(500, "boom");          // registered first, so it is used first, once
    server();
    renderApp("/");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("$6,000.00")).toBeInTheDocument();
  });

  it("invites a new user to add their first transaction", async () => {
    server();
    mock.onGet("/dashboard/summary/").reply(200, {
      ...DASHBOARD, income: "0.00", expenses: "0.00", balance: "0.00", savings_percent: null, budget: { overall: null, categories_at_risk: 0, categories_exceeded: 0 },
      comparison: { previous_month: "2026-02", income: { current: "0.00", previous: "0.00", change_percent: null }, expenses: { current: "0.00", previous: "0.00", change_percent: null } },
      recent_transactions: [], insights: [] });
    renderApp("/");
    expect(await screen.findByText("Nothing recorded in March 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add a transaction" })).toHaveAttribute("href", "/transactions");
    expect(screen.getByRole("link", { name: "Set a budget" })).toBeInTheDocument();
    expect(screen.getByText("Add income to see your savings rate")).toBeInTheDocument();
  });

  it("shows overspending as a negative savings rate with a plain explanation", async () => {
    server();
    mock.onGet("/dashboard/summary/").reply(200, { ...DASHBOARD, savings_percent: -20.0, balance: "-500.00" });
    renderApp("/");
    expect(await screen.findByText("−20%")).toBeInTheDocument();
    expect(screen.getByText("You spent more than you earned")).toBeInTheDocument();
  });
});
