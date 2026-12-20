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
import { currentMonth } from "@/utils/dates";

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const c = (id, name, type = "expense", color = "#64748B") => ({ id, name, type, icon: "tag", color, is_system: true });
const CATEGORIES = [c(1, "Food", "expense", "#F97316"), c(2, "Rent", "expense", "#14B8A6"), c(3, "Shopping"), c(4, "Travel"), c(5, "Bills"), c(11, "Salary", "income")];
const row = (budget_id, category, amount, spent, remaining, percent_used, status) => ({ budget_id, category, amount, spent, remaining, percent_used, status });
const FOOD = { id: 1, name: "Food", icon: "utensils", color: "#F97316" };
const base = () => ({
  month: "2026-03", total_spent: "2500.00",
  overall: { budget_id: 1, amount: "3000.00", spent: "2500.00", remaining: "500.00", percent_used: 83.3, status: "warning" },
  categories: [
    row(2, FOOD, "450.00", "500.00", "-50.00", 111.1, "exceeded"),
    row(3, { id: 3, name: "Shopping", icon: "tag", color: "#EC4899" }, "600.00", "500.00", "100.00", 83.3, "warning"),
    row(4, { id: 2, name: "Rent", icon: "home", color: "#14B8A6" }, "2000.00", "1500.00", "500.00", 75.0, "ok"),
  ],
});
const EMPTY = { month: "2026-03", total_spent: "0.00", overall: null, categories: [] };

let mock, summary;
const summaryCalls = () => mock.history.get.filter((r) => r.url === "/budgets/summary/");
const lastMonth = () => summaryCalls().at(-1)?.params.month;
const unreadCalls = () => mock.history.get.filter((r) => r.url === "/notifications/unread-count/").length;

function server(data = base()) {
  summary = data;
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, CATEGORIES);
  mock.onGet("/budgets/summary/").reply((cfg) => [200, { ...summary, month: cfg.params.month }]);
}
const renderAt = (path = "/budgets?month=2026-03") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const ready = () => screen.findByText("Overall monthly budget");

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("budgets overview", () => {
  it("shows the overall budget with its status, remaining amount and progress", async () => {
    server();
    renderAt();
    await ready();
    expect(screen.getByText("$2,500.00")).toBeInTheDocument();
    expect(screen.getByText("spent of $3,000.00 (83.3% used)")).toBeInTheDocument();
    expect(screen.getByText("$500.00 left")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Overall monthly budget used" })).toHaveAttribute("aria-valuenow", "83");
    expect(within(screen.getByText("Overall monthly budget").parentElement).getByText("Close to the limit")).toBeInTheDocument();
  });

  it("shows every category with spent vs planned, and an overspent one clearly", async () => {
    server();
    renderAt();
    await ready();
    const rows = within(screen.getByRole("list"));
    const food = within(rows.getByText("Food").closest("li"));
    expect(food.getByText("$500.00")).toBeInTheDocument();
    expect(food.getByText("of $450.00")).toBeInTheDocument();
    expect(food.getByText("Over budget")).toBeInTheDocument();
    expect(food.getByText(/\$50\.00 over the limit · 111\.1% used/)).toBeInTheDocument();
    expect(food.getByRole("progressbar", { name: "Food budget used" })).toHaveAttribute("aria-valuenow", "100");   // bar stops at full
    const rent = within(rows.getByText("Rent").closest("li"));
    expect(rent.getByText("On track")).toBeInTheDocument();
    expect(rent.getByText(/\$500\.00 left · 75% used/)).toBeInTheDocument();
    expect(await screen.findByRole("img", { name: /Bar chart comparing the planned amount/ })).toBeInTheDocument();
  });

  it("asks for the current month in the user's timezone by default", async () => {
    server();
    renderAt("/budgets");
    await ready();
    expect(lastMonth()).toBe(currentMonth("UTC"));
    expect(screen.queryByRole("button", { name: "This month" })).not.toBeInTheDocument();
  });

  it("ignores a nonsense month in the address", async () => {
    server();
    renderAt("/budgets?month=banana");
    await ready();
    expect(lastMonth()).toBe(currentMonth("UTC"));
  });

  it("moves between months and can jump back to this month", async () => {
    server();
    renderAt("/budgets?month=2026-03");
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Previous month" }));
    await waitFor(() => expect(lastMonth()).toBe("2026-02"));
    expect(screen.getByText("February 2026")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    await waitFor(() => expect(lastMonth()).toBe("2026-04"));
    await userEvent.click(screen.getByRole("button", { name: "This month" }));
    await waitFor(() => expect(lastMonth()).toBe(currentMonth("UTC")));
    expect(screen.queryByRole("button", { name: "This month" })).not.toBeInTheDocument();
  });

  it("explains an empty month and offers the next step", async () => {
    server(EMPTY);
    renderAt();
    expect(await screen.findByText("No monthly budget for March 2026")).toBeInTheDocument();
    expect(screen.getByText(/You've spent \$0\.00 so far/)).toBeInTheDocument();
    expect(screen.getByText(/No category budgets for March 2026/)).toBeInTheDocument();
    expect(screen.queryByText("Planned vs spent")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set monthly budget" })).toBeInTheDocument();
  });

  it("shows an error with a retry that recovers", async () => {
    mock.onGet("/budgets/summary/").replyOnce(500, "boom");
    server();
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await ready()).toBeInTheDocument();
  });
});

describe("adding a budget", () => {
  const openAdd = async (name = "Add budget") => {
    await userEvent.click(screen.getByRole("button", { name }));
    return within(await screen.findByRole("dialog", { name: "Add budget" }));
  };

  it("only offers categories that do not have a budget yet, and no second overall budget", async () => {
    server();
    renderAt();
    await ready();
    const d = await openAdd();
    const options = within(d.getByLabelText("Budget for")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Travel", "Bills"]);                         // Food, Shopping, Rent are taken; overall exists
    expect(d.getByText("For March 2026")).toBeInTheDocument();
  });

  it("creates a category budget for the month being viewed, then refreshes everything", async () => {
    mock.onPost("/budgets/").reply(201, { id: 9 });
    server();
    renderAt("/budgets?month=2026-02");
    await ready();
    const unreadBefore = unreadCalls();
    const d = await openAdd();
    await userEvent.selectOptions(d.getByLabelText("Budget for"), "Travel");
    await userEvent.type(d.getByLabelText("Amount (USD)"), "150");
    await userEvent.click(d.getByRole("button", { name: "Add budget" }));
    expect(await screen.findByText("Budget added")).toBeInTheDocument();
    expect(JSON.parse(mock.history.post.find((r) => r.url === "/budgets/").data)).toEqual({ category: 4, month: "2026-02", amount: "150" });
    await waitFor(() => expect(summaryCalls().length).toBeGreaterThan(1));
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(unreadBefore));   // a new budget can raise an alert at once
  });

  it("creates the overall budget from the empty state", async () => {
    mock.onPost("/budgets/").reply(201, { id: 9 });
    server(EMPTY);
    renderAt();
    await userEvent.click(await screen.findByRole("button", { name: "Set monthly budget" }));
    const d = within(await screen.findByRole("dialog", { name: "Add budget" }));
    expect(d.getByLabelText("Budget for")).toHaveValue("overall");
    await userEvent.type(d.getByLabelText("Amount (USD)"), "3000.50");
    await userEvent.click(d.getByRole("button", { name: "Add budget" }));
    await screen.findByText("Budget added");
    expect(JSON.parse(mock.history.post.find((r) => r.url === "/budgets/").data)).toEqual({ category: null, month: "2026-03", amount: "3000.50" });
  });

  it.each([["", /Enter an amount/], ["12,5", /Use a dot/], ["0", /greater than zero/]])("checks the amount %j before sending", async (amount, message) => {
    server();
    renderAt();
    await ready();
    const d = await openAdd();
    if (amount) await userEvent.type(d.getByLabelText("Amount (USD)"), amount);
    await userEvent.click(d.getByRole("button", { name: "Add budget" }));
    expect(await d.findByText(message)).toBeInTheDocument();
    await waitFor(() => expect(d.getByLabelText("Amount (USD)")).toHaveFocus());
    expect(mock.history.post.filter((r) => r.url === "/budgets/")).toHaveLength(0);
  });

  it("shows the server's explanation when a budget already exists", async () => {
    mock.onPost("/budgets/").reply(400, envelope("validation_error", "Invalid input.", { non_field_errors: ["A budget for this category already exists for 2026-03."] }));
    server();
    renderAt();
    await ready();
    const d = await openAdd();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "100");
    await userEvent.click(d.getByRole("button", { name: "Add budget" }));
    expect(await d.findByRole("alert")).toHaveTextContent("A budget for this category already exists");
    expect(d.getByRole("button", { name: "Add budget" })).toBeEnabled();
  });

  it("disables the button when every budget for the month already exists", async () => {
    const full = base();
    full.categories.push(row(5, { id: 4, name: "Travel", icon: "t", color: "#000" }, "1.00", "0.00", "1.00", 0, "ok"), row(6, { id: 5, name: "Bills", icon: "t", color: "#000" }, "1.00", "0.00", "1.00", 0, "ok"));
    server(full);
    renderAt();
    await ready();
    expect(screen.getByRole("button", { name: "Add budget" })).toBeDisabled();
  });
});

describe("editing and deleting", () => {
  it("lets you change only the amount", async () => {
    mock.onPatch("/budgets/2/").reply(200, { id: 2 });
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Edit Food budget" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Food budget" });
    const d = within(dialog);
    expect(d.getByText("For March 2026")).toBeInTheDocument();
    expect(d.queryByLabelText("Budget for")).not.toBeInTheDocument();
    expect(d.getByLabelText("Amount (USD)")).toHaveValue("450.00");
    await userEvent.clear(d.getByLabelText("Amount (USD)"));
    await userEvent.type(d.getByLabelText("Amount (USD)"), "500");
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Budget updated")).toBeInTheDocument();
    expect(JSON.parse(mock.history.patch[0].data)).toEqual({ amount: "500" });
  });

  it("edits the overall budget", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Edit overall monthly budget" }));
    expect(await screen.findByRole("dialog", { name: "Edit overall monthly budget" })).toBeInTheDocument();
  });

  it("asks before deleting, then deletes and refreshes", async () => {
    mock.onDelete("/budgets/2/").reply(204);
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Delete Food budget" }));
    const d = within(await screen.findByRole("dialog", { name: "Delete this budget?" }));
    expect(d.getByText("Food budget")).toBeInTheDocument();
    expect(d.getByText("$450.00 for March 2026")).toBeInTheDocument();
    expect(d.getByText(/only the limit is removed/)).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Cancel" }));
    expect(mock.history.delete).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Delete Food budget" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Budget deleted")).toBeInTheDocument();
    expect(mock.history.delete).toHaveLength(1);
    await waitFor(() => expect(summaryCalls().length).toBeGreaterThan(1));
  });

  it("reports a failed delete and leaves the dialog open", async () => {
    mock.onDelete("/budgets/2/").reply(500, "boom");
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Delete Food budget" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
