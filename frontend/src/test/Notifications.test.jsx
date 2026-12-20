import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MockAdapter from "axios-mock-adapter";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { tokenStore } from "@/api/tokenStore";
import App from "@/App";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const HOUR = 3_600_000;
const at = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const note = (id, over = {}) => ({ id, type: "budget_warning", title: `Food budget at 85% #${id}`, message: "You've used 85% of your Food budget for March 2026 (USD 425.00 of 500.00).",
  is_read: false, metadata: { budget_id: 1, category_id: 1, month: "2026-03", percent_used: 85 }, created_at: at(0), ...over });

let mock, store, failRead;
const listCalls = () => mock.history.get.filter((r) => r.url === "/notifications/");
const lastParams = () => listCalls().at(-1)?.params;
const unreadCalls = () => mock.history.get.filter((r) => r.url === "/notifications/unread-count/").length;

function server(items, { count } = {}) {
  store = { items, count };
  failRead = false;
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/categories/").reply(200, []);
  mock.onGet("/budgets/summary/").reply(200, { month: "2026-03", total_spent: "0.00", overall: null, categories: [] });
  mock.onGet("/notifications/unread-count/").reply(() => [200, { count: store.items.filter((n) => !n.is_read).length }]);
  mock.onGet("/notifications/").reply((cfg) => {
    const results = cfg.params?.is_read === false ? store.items.filter((n) => !n.is_read) : store.items;
    return [200, { count: store.count ?? results.length, next: null, previous: null, results }];
  });
  mock.onPost(/\/notifications\/\d+\/read\//).reply((cfg) => {
    if (failRead) return [500, "boom"];
    const id = Number(cfg.url.match(/notifications\/(\d+)\//)[1]);
    store.items = store.items.map((n) => (n.id === id ? { ...n, is_read: true } : n));
    return [200, store.items.find((n) => n.id === id)];
  });
  mock.onPost("/notifications/read-all/").reply(() => {
    const updated = store.items.filter((n) => !n.is_read).length;
    store.items = store.items.map((n) => ({ ...n, is_read: true }));
    return [200, { updated }];
  });
}
const renderAt = (path = "/notifications") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const list = () => screen.findByRole("heading", { name: "Today" });

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("the list", () => {
  it("groups by day, shows when each happened and marks unread ones", async () => {
    server([note(1), note(2, { is_read: true, title: "Rent added", type: "recurring_generated", message: "Rent was added.", created_at: at(24 * HOUR) }),
      note(3, { type: "goal_completed", title: "Goal reached: Laptop", message: "You made it.", created_at: at(10 * 24 * HOUR) })]);
    renderAt();
    await list();
    expect(screen.getByRole("heading", { name: "Yesterday" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toHaveLength(3);
    expect(screen.getByText("just now")).toBeInTheDocument();
    expect(screen.getByText("yesterday")).toBeInTheDocument();
    const first = screen.getByText(/Food budget at 85% #1/).closest("li");
    expect(within(first).getByText("(unread)")).toBeInTheDocument();                 // announced to screen readers
    expect(within(screen.getByText("Rent added").closest("li")).queryByText("(unread)")).not.toBeInTheDocument();
    expect(await screen.findByText("2 unread")).toBeInTheDocument();
  });

  it("links each kind of notification to where it belongs", async () => {
    server([note(1), note(2, { type: "recurring_generated", title: "Rent added" }), note(3, { type: "goal_completed", title: "Goal reached" }),
      note(4, { type: "monthly_summary", title: "March summary" })]);
    renderAt();
    await list();
    expect(screen.getByRole("link", { name: "View budget" })).toHaveAttribute("href", "/budgets?month=2026-03");
    expect(screen.getByRole("link", { name: "View recurring payments" })).toHaveAttribute("href", "/recurring");
    expect(screen.getByRole("link", { name: "View goal" })).toHaveAttribute("href", "/goals");
    expect(screen.getByRole("link", { name: "See analytics" })).toHaveAttribute("href", "/analytics");
  });

  it("invites you to relax when there is nothing", async () => {
    server([]);
    renderAt();
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
    expect(screen.getByText("No unread notifications")).toBeInTheDocument();
  });

  it("shows an error with a retry that recovers", async () => {
    mock.onGet("/notifications/").replyOnce(500, "boom");
    server([note(1)]);
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await list()).toBeInTheDocument();
  });

  it("pages through long histories", async () => {
    server([note(1)], { count: 45 });
    renderAt();
    expect(await screen.findByText("Showing 1–20 of 45")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastParams()).toMatchObject({ page: 2 }));
  });
});

describe("filtering", () => {
  it("shows only unread when asked, and says so when there are none", async () => {
    server([note(1, { is_read: true })]);
    renderAt();
    await list();
    await userEvent.click(screen.getByRole("radio", { name: "Unread" }));
    await waitFor(() => expect(lastParams()).toEqual({ is_read: false }));
    expect(await screen.findByText("Nothing unread")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show all notifications" }));
    await waitFor(() => expect(lastParams()).toEqual({}));
    expect(await list()).toBeInTheDocument();
  });

  it("remembers the filter in the address", async () => {
    server([note(1)]);
    renderAt("/notifications?filter=unread");
    await list();
    expect(lastParams()).toEqual({ is_read: false });
    expect(screen.getByRole("radio", { name: "Unread" })).toBeChecked();
  });
});

describe("reading", () => {
  const markButton = (n) => screen.getByRole("button", { name: `Mark "Food budget at 85% #${n}" as read` });

  it("marks one as read straight away and updates the counts and the sidebar badge", async () => {
    server([note(1), note(2)]);
    renderAt();
    await list();
    expect(await screen.findByText("2 unread")).toBeInTheDocument();
    const before = unreadCalls();
    await userEvent.click(markButton(1));
    expect(within(screen.getByText(/#1/).closest("li")).queryByText("(unread)")).not.toBeInTheDocument();   // no waiting for the server
    expect(mock.history.post.some((r) => /\/notifications\/1\/read\//.test(r.url))).toBe(true);
    expect(await screen.findByText("1 unread")).toBeInTheDocument();
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(before));                                          // badge refetched
    expect(screen.queryByRole("button", { name: /Mark "Food budget at 85% #1" as read/ })).not.toBeInTheDocument();
  });

  it("puts things back and says so if the server refuses", async () => {
    server([note(1)]);
    renderAt();
    await list();
    failRead = true;
    await userEvent.click(markButton(1));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByText(/#1/).closest("li")).getByText("(unread)")).toBeInTheDocument());
  });

  it("removes an item from the unread view once it is read", async () => {
    server([note(1), note(2)]);
    renderAt("/notifications?filter=unread");
    await list();
    await userEvent.click(markButton(1));
    await waitFor(() => expect(screen.queryByText(/#1/)).not.toBeInTheDocument());
    expect(screen.getByText(/#2/)).toBeInTheDocument();
  });

  it("marks everything read in one go", async () => {
    server([note(1), note(2)]);
    renderAt();
    await list();
    await screen.findByText("2 unread");
    await userEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("All caught up")).toBeInTheDocument();
    expect(mock.history.post.some((r) => r.url === "/notifications/read-all/")).toBe(true);
    expect(await screen.findByText("No unread notifications")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeDisabled();
    expect(screen.queryByText("(unread)")).not.toBeInTheDocument();
  });

  it("marks it read and takes you to the budget when you follow its link", async () => {
    server([note(1)]);
    renderAt();
    await list();
    await userEvent.click(screen.getByRole("link", { name: "View budget" }));
    expect(await screen.findByText("No monthly budget for March 2026")).toBeInTheDocument();     // landed on the right month
    expect(mock.history.post.some((r) => /\/notifications\/1\/read\//.test(r.url))).toBe(true);
  });

  it("does not mark an already-read notification again when following its link", async () => {
    server([note(1, { is_read: true })]);
    renderAt();
    await list();
    await userEvent.click(screen.getByRole("link", { name: "View budget" }));
    await screen.findByText("No monthly budget for March 2026");
    expect(mock.history.post.some((r) => /\/read\//.test(r.url))).toBe(false);
  });
});
