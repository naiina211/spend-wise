import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MockAdapter from "axios-mock-adapter";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { tokenStore } from "@/api/tokenStore";
import App from "@/App";
import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { todayIn } from "@/utils/dates";

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const TODAY = todayIn("UTC");
const inDays = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const c = (id, name, type = "expense", color = "#64748B") => ({ id, name, type, icon: "tag", color, is_system: true });
const CATEGORIES = [c(1, "Food", "expense", "#F97316"), c(2, "Rent", "expense", "#14B8A6"), c(3, "Entertainment"), c(11, "Salary", "income", "#10B981")];
const rule = (id, over = {}) => ({ id, type: "expense", category: 2, category_detail: { id: 2, name: "Rent", icon: "home", color: "#14B8A6" }, amount: "1350.00", description: "Apartment rent",
  payment_method: "bank_transfer", notes: "", frequency: "monthly", start_date: "2026-01-03", end_date: null, next_due_date: inDays(5), occurrences_generated: 11, is_active: true, status: "active", ...over });
const RENT = rule(1);
const SALARY = rule(2, { type: "income", category: 11, category_detail: { id: 11, name: "Salary", icon: "b", color: "#10B981" }, amount: "4200.00", description: "Monthly salary", payment_method: "bank_transfer", next_due_date: inDays(0) });
const GYM = rule(3, { description: "Gym", category: 3, category_detail: { id: 3, name: "Entertainment", icon: "t", color: "#A855F7" }, amount: "30.00", frequency: "weekly", is_active: false, status: "paused" });
const OLD = rule(4, { description: "Old subscription", amount: "9.99", end_date: "2026-06-30", is_active: false, status: "completed", next_due_date: "2026-07-15" });

let mock, S;
const calls = (method, matcher) => mock.history[method].filter((r) => (matcher instanceof RegExp ? matcher.test(r.url) : r.url === matcher));
const listParams = () => calls("get", "/recurring/").at(-1)?.params;
const unreadCalls = () => calls("get", "/notifications/unread-count/").length;

function server(over = {}) {
  S = { rules: [RENT, SALARY, GYM, OLD], count: undefined, ...over };
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, CATEGORIES);
  mock.onGet("/recurring/").reply((cfg) => {
    const p = cfg.params ?? {};
    let rows = S.rules;
    if ("is_active" in p) rows = rows.filter((r) => r.is_active === p.is_active);
    if (p.type) rows = rows.filter((r) => r.type === p.type);
    if (p.search) rows = rows.filter((r) => r.description.toLowerCase().includes(p.search.toLowerCase()));
    return [200, { count: S.count ?? rows.length, next: null, previous: null, results: rows }];
  });
}
const remember = (updated) => { S.rules = S.rules.map((r) => (r.id === updated.id ? updated : r)); return updated; };
const renderAt = (path = "/recurring") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const row = (description) => within(screen.getByText(description, { selector: "p" }).closest("li"));
const ready = () => screen.findByText("Apartment rent");

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("the list", () => {
  it("shows what each payment is, how often, when it is next due and how it stands", async () => {
    server();
    renderAt();
    await ready();
    expect(screen.getByText("4 recurring payments")).toBeInTheDocument();
    const rent = row("Apartment rent");
    expect(rent.getByText("−$1,350.00")).toBeInTheDocument();
    expect(rent.getByText("Monthly")).toBeInTheDocument();
    expect(rent.getByText("Rent")).toBeInTheDocument();
    expect(rent.getByText("in 5 days")).toBeInTheDocument();
    expect(rent.getByText(/^Next /)).toBeInTheDocument();
    expect(rent.getByText("Active")).toBeInTheDocument();
    const salary = row("Monthly salary");
    expect(salary.getByText("+$4,200.00")).toBeInTheDocument();
    expect(salary.getByText("today")).toBeInTheDocument();
  });

  it("explains paused and ended payments, and does not offer to resume one that has ended", async () => {
    server();
    renderAt();
    await ready();
    const gym = row("Gym");
    expect(gym.getByText("Paused", { selector: "span" })).toBeInTheDocument();
    expect(gym.getByText("No payments are added")).toBeInTheDocument();
    expect(gym.getByRole("button", { name: "Resume Gym" })).toBeInTheDocument();
    const old = row("Old subscription");
    expect(old.getByText("Ended", { selector: "span" })).toBeInTheDocument();
    expect(old.getByText(/until Jun 30, 2026/)).toBeInTheDocument();
    expect(old.queryByRole("button", { name: /Resume|Pause/ })).not.toBeInTheDocument();
  });

  it("asks for the soonest first by default", async () => {
    server();
    renderAt();
    await ready();
    expect(listParams()).toEqual({ ordering: "next_due_date" });
  });
});

describe("filtering", () => {
  it("filters by status, using the API's is_active", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "Active" }));
    await waitFor(() => expect(listParams()).toMatchObject({ is_active: true }));
    await userEvent.click(screen.getByRole("radio", { name: "Paused or ended" }));
    await waitFor(() => expect(listParams()).toMatchObject({ is_active: false }));
    expect(await screen.findByText("Gym")).toBeInTheDocument();
    expect(screen.queryByText("Apartment rent")).not.toBeInTheDocument();
  });

  it("filters by type and by search, once typing pauses", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "Income" }));
    await waitFor(() => expect(listParams()).toMatchObject({ type: "income" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "sal");
    await waitFor(() => expect(listParams()).toMatchObject({ type: "income", search: "sal" }), { timeout: 2000 });
    expect(calls("get", "/recurring/").some((r) => ["s", "sa"].includes(r.params.search))).toBe(false);
  });

  it("reads filters from the address, and clears them all", async () => {
    server();
    renderAt("/recurring?status=active&type=expense&q=zzz");
    expect(await screen.findByText("Nothing matches")).toBeInTheDocument();
    expect(listParams()).toEqual({ ordering: "next_due_date", is_active: true, type: "expense", search: "zzz" });
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("zzz");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(listParams()).toEqual({ ordering: "next_due_date" }));
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("");
  });

  it("invites a first payment when there are none", async () => {
    server({ rules: [] });
    renderAt();
    expect(await screen.findByText("No recurring payments yet")).toBeInTheDocument();
    await userEvent.click(within(screen.getByText("No recurring payments yet").closest("div")).getByRole("button", { name: /Add recurring payment/ }));
    expect(await screen.findByRole("dialog", { name: "Add recurring payment" })).toBeInTheDocument();
  });

  it("shows an error with a retry that recovers", async () => {
    mock.onGet("/recurring/").replyOnce(500, "boom");
    server();
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await ready()).toBeInTheDocument();
  });
});

describe("pausing and resuming", () => {
  it("pauses a payment and then resumes it", async () => {
    mock.onPost("/recurring/1/pause/").reply(() => [200, remember(rule(1, { is_active: false, status: "paused" }))]);
    mock.onPost("/recurring/1/resume/").reply(() => [200, remember(rule(1))]);
    server();
    renderAt();
    await ready();
    await userEvent.click(within(screen.getByText("Apartment rent").closest("li")).getByRole("button", { name: "Pause Apartment rent" }));
    expect(await screen.findByText("Paused", { selector: ".fixed *" })).toBeInTheDocument();
    await waitFor(() => expect(row("Apartment rent").getByText("No payments are added")).toBeInTheDocument());
    await userEvent.click(row("Apartment rent").getByRole("button", { name: "Resume Apartment rent" }));
    await waitFor(() => expect(row("Apartment rent").getByText("in 5 days")).toBeInTheDocument());
    expect(calls("post", /pause|resume/).map((r) => r.url)).toEqual(["/recurring/1/pause/", "/recurring/1/resume/"]);
  });

  it("refreshes the badge after resuming, because that can add a payment at once", async () => {
    mock.onPost("/recurring/3/resume/").reply(() => [200, remember(rule(3, { description: "Gym", status: "active", is_active: true }))]);
    server();
    renderAt();
    await ready();
    const before = unreadCalls();
    await userEvent.click(row("Gym").getByRole("button", { name: "Resume Gym" }));
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(before));
  });

  it("relays the server's reason when a payment can no longer be resumed", async () => {
    mock.onPost("/recurring/3/resume/").reply(409, envelope("recurring_ended", "Every remaining occurrence has already passed, so there is nothing to resume."));
    server();
    renderAt();
    await ready();
    await userEvent.click(row("Gym").getByRole("button", { name: "Resume Gym" }));
    expect(await screen.findByText(/nothing to resume/)).toBeInTheDocument();
    expect(row("Gym").getByRole("button", { name: "Resume Gym" })).toBeEnabled();          // still there, nothing changed
  });
});

describe("adding", () => {
  const open = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Add recurring payment" }));
    return within(await screen.findByRole("dialog", { name: "Add recurring payment" }));
  };

  it("starts today, monthly, as an expense, with only expense categories", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    expect(d.getByRole("radio", { name: "Expense" })).toBeChecked();
    expect(d.getByLabelText("Repeats")).toHaveValue("monthly");
    expect(d.getByLabelText("Starts on")).toHaveValue(TODAY);
    expect(within(d.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a category", "Food", "Rent", "Entertainment"]);
    await userEvent.click(d.getByRole("radio", { name: "Income" }));
    expect(within(d.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a category", "Salary"]);
  });

  it("checks the form before sending", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "1,5");
    fireEvent.change(d.getByLabelText("Ends on"), { target: { value: "2000-01-01" } });
    await userEvent.click(d.getByRole("button", { name: "Add recurring payment" }));
    expect(await d.findByText(/Use a dot for decimals/)).toBeInTheDocument();
    expect(d.getByText("Choose a category.")).toBeInTheDocument();
    expect(d.getByText("Add a short description.")).toBeInTheDocument();
    expect(d.getByText("The end date can't be before the start date.")).toBeInTheDocument();
    await waitFor(() => expect(d.getByLabelText("Amount (USD)")).toHaveFocus());
    expect(calls("post", "/recurring/")).toHaveLength(0);
  });

  const fill = async (d, { start } = {}) => {
    await userEvent.type(d.getByLabelText("Amount (USD)"), "15.99");
    await userEvent.selectOptions(d.getByLabelText("Category"), "Entertainment");
    await userEvent.type(d.getByLabelText("Description"), "  Streaming ");
    await userEvent.selectOptions(d.getByLabelText("Repeats"), "Weekly");
    if (start) fireEvent.change(d.getByLabelText("Starts on"), { target: { value: start } });
  };

  it("adds one that starts today, and says the due payments were added", async () => {
    mock.onPost("/recurring/").reply(201, rule(9, { start_date: TODAY }));
    server();
    renderAt();
    await ready();
    const before = unreadCalls();
    const d = await open();
    await fill(d);
    await userEvent.click(d.getByRole("button", { name: "Add recurring payment" }));
    expect(await screen.findByText(/payments already due were added to your transactions/)).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/recurring/")[0].data)).toEqual({
      type: "expense", category: 3, amount: "15.99", description: "Streaming", payment_method: "other", notes: "", frequency: "weekly", start_date: TODAY, end_date: null });
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(before));
  });

  it("adds one that starts later with an end date, with a simpler message", async () => {
    mock.onPost("/recurring/").reply(201, rule(9, { start_date: inDays(30) }));
    server();
    renderAt();
    await ready();
    const d = await open();
    await fill(d, { start: inDays(30) });
    fireEvent.change(d.getByLabelText("Ends on"), { target: { value: inDays(400) } });
    await userEvent.click(d.getByRole("button", { name: "Add recurring payment" }));
    expect(await screen.findByText("Recurring payment added")).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/recurring/")[0].data)).toMatchObject({ start_date: inDays(30), end_date: inDays(400) });
  });

  it("shows the server's explanation next to the field", async () => {
    mock.onPost("/recurring/").reply(400, envelope("validation_error", "Invalid input.", { start_date: ["The start date must be within the last year or the next 10 years."] }));
    server();
    renderAt();
    await ready();
    const d = await open();
    await fill(d, { start: "2020-01-01" });
    await userEvent.click(d.getByRole("button", { name: "Add recurring payment" }));
    expect(await d.findByText(/within the last year or the next 10 years/)).toBeInTheDocument();
    expect(d.getByLabelText("Description")).toHaveValue("  Streaming ");
  });
});

describe("editing", () => {
  it("shows what cannot change, and only sends what can", async () => {
    mock.onPatch("/recurring/1/").reply(() => [200, remember(rule(1, { amount: "1400.00" }))]);
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Edit Apartment rent" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit recurring payment" }));
    expect(d.getByText("Expense")).toBeInTheDocument();
    expect(d.getByText("Monthly")).toBeInTheDocument();
    expect(d.getByText("Jan 3, 2026")).toBeInTheDocument();
    expect(d.getByText(/To change them, delete this and add a new one/)).toBeInTheDocument();
    expect(d.queryByLabelText("Repeats")).not.toBeInTheDocument();
    expect(d.queryByLabelText("Starts on")).not.toBeInTheDocument();
    expect(d.queryByRole("radio")).not.toBeInTheDocument();
    expect(d.getByLabelText("Amount (USD)")).toHaveValue("1350.00");
    await userEvent.clear(d.getByLabelText("Amount (USD)"));
    await userEvent.type(d.getByLabelText("Amount (USD)"), "1400");
    fireEvent.change(d.getByLabelText("Ends on"), { target: { value: inDays(200) } });
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Recurring payment updated")).toBeInTheDocument();
    const sent = JSON.parse(calls("patch", "/recurring/1/")[0].data);
    expect(sent).toEqual({ category: 2, amount: "1400", description: "Apartment rent", payment_method: "bank_transfer", notes: "", end_date: inDays(200) });
    expect(sent).not.toHaveProperty("frequency");
    expect(sent).not.toHaveProperty("start_date");
    expect(sent).not.toHaveProperty("type");
  });
});

describe("deleting", () => {
  it("asks first, explains what stays, then deletes", async () => {
    mock.onDelete("/recurring/1/").reply(204);
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Delete Apartment rent" }));
    const d = within(await screen.findByRole("dialog", { name: "Delete this recurring payment?" }));
    expect(d.getByText("$1,350.00 · monthly")).toBeInTheDocument();
    expect(d.getByText(/Transactions it already created stay in your list/)).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Cancel" }));
    expect(calls("delete", "/recurring/1/")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Delete Apartment rent" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Recurring payment deleted")).toBeInTheDocument();
    expect(calls("delete", "/recurring/1/")).toHaveLength(1);
  });
});
