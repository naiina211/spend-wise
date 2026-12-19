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
const cat = (id, name, type, color = "#64748B") => ({ id, name, type, icon: "tag", color, is_system: true });
const CATEGORIES = [cat(1, "Food", "expense", "#F97316"), cat(2, "Rent", "expense", "#14B8A6"), cat(3, "Shopping", "expense"),
  cat(11, "Salary", "income", "#10B981"), cat(12, "Freelancing", "income")];
const tx = (over = {}) => ({ id: 1, type: "expense", category: 1, category_detail: { id: 1, name: "Food", icon: "utensils", color: "#F97316" },
  amount: "250.50", description: "Groceries", date: "2026-03-10", payment_method: "upi", notes: "", recurring_source: null, ...over });
const SALARY = tx({ id: 2, type: "income", category: 11, category_detail: { id: 11, name: "Salary", icon: "briefcase", color: "#10B981" },
  amount: "5000.00", description: "March salary", date: "2026-03-01", payment_method: "bank_transfer", recurring_source: 3 });

let mock, rows, total;
const listCalls = () => mock.history.get.filter((r) => r.url === "/transactions/");
const lastParams = () => listCalls().at(-1)?.params;

function server({ list = [tx(), SALARY], count } = {}) {
  rows = list;
  total = count;
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, CATEGORIES);
  mock.onGet("/transactions/").reply(() => [200, { count: total ?? rows.length, next: null, previous: null, results: rows }]);
}

const renderAt = (path = "/transactions") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const table = () => within(screen.getByRole("table"));
const pageReady = () => screen.findByRole("table");

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("listing", () => {
  it("shows signed amounts, categories, dates and recurring rows", async () => {
    server();
    renderAt();
    await pageReady();
    expect(table().getByText("−$250.50")).toBeInTheDocument();
    expect(table().getByText("+$5,000.00")).toBeInTheDocument();
    expect(table().getByText("Mar 10, 2026")).toBeInTheDocument();
    expect(table().getByText("Food")).toBeInTheDocument();
    expect(table().getByText("Salary")).toBeInTheDocument();
    expect(table().getByText("UPI")).toBeInTheDocument();
    expect(table().getByText("Recurring")).toBeInTheDocument();
    expect(screen.getByText("2 transactions")).toBeInTheDocument();
  });

  it("asks for newest first by default and nothing else", async () => {
    server();
    renderAt();
    await pageReady();
    expect(lastParams()).toEqual({ ordering: "-date" });
  });

  it("reads filters from the address and shows them in the controls", async () => {
    server();
    renderAt("/transactions?type=income&q=salary&sort=amount&from=2026-01-01");
    await pageReady();
    expect(lastParams()).toEqual({ ordering: "amount", search: "salary", type: "income", date_from: "2026-01-01" });
    expect(screen.getByRole("radio", { name: "Income" })).toBeChecked();
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("salary");
    expect(screen.getByLabelText("From")).toHaveValue("2026-01-01");
    expect(screen.getByText("2 transactions match your filters")).toBeInTheDocument();
  });

  it("ignores junk in the address instead of sending it to the API", async () => {
    server();
    renderAt("/transactions?type=gift&page=-2&sort=hax&category=abc");
    await pageReady();
    expect(lastParams()).toEqual({ ordering: "-date" });
  });
});

describe("filtering and sorting", () => {
  beforeEach(() => server());

  it("waits for a pause in typing before searching", async () => {
    renderAt();
    await pageReady();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "rent");
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date", search: "rent" }), { timeout: 2000 });
    expect(listCalls().some((r) => ["r", "re", "ren"].includes(r.params.search))).toBe(false);
  });

  it("filters by type", async () => {
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("radio", { name: "Expenses" }));
    await waitFor(() => expect(lastParams()).toMatchObject({ type: "expense" }));
  });

  it("filters by category, and drops a category that no longer fits the chosen type", async () => {
    renderAt();
    await pageReady();
    await userEvent.selectOptions(screen.getByLabelText("Category"), "Salary");
    await waitFor(() => expect(lastParams()).toMatchObject({ category: "11" }));
    await userEvent.click(screen.getByRole("radio", { name: "Expenses" }));
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date", type: "expense" }));
    expect(screen.getByLabelText("Category")).toHaveValue("");
  });

  it("filters by payment method and date range", async () => {
    renderAt();
    await pageReady();
    await userEvent.selectOptions(screen.getByLabelText("Payment method"), "UPI");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-03-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-31" } });
    await waitFor(() => expect(lastParams()).toMatchObject({ payment_method: "upi", date_from: "2026-03-01", date_to: "2026-03-31" }));
    expect(screen.getByLabelText("From")).toHaveAttribute("max", "2026-03-31");
    expect(screen.getByLabelText("To")).toHaveAttribute("min", "2026-03-01");
  });

  it("sorts from the dropdown", async () => {
    renderAt();
    await pageReady();
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "Smallest amount");
    await waitFor(() => expect(lastParams().ordering).toBe("amount"));
  });

  it("sorts from the column headers and announces the direction", async () => {
    renderAt();
    await pageReady();
    const th = (name) => screen.getByRole("columnheader", { name });
    expect(th(/Date/)).toHaveAttribute("aria-sort", "descending");
    await userEvent.click(screen.getByRole("button", { name: "Sort by amount" }));
    await waitFor(() => expect(lastParams().ordering).toBe("-amount"));
    expect(th(/Amount/)).toHaveAttribute("aria-sort", "descending");
    await userEvent.click(screen.getByRole("button", { name: "Sort by amount" }));
    await waitFor(() => expect(lastParams().ordering).toBe("amount"));
    expect(th(/Amount/)).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(screen.getByRole("button", { name: "Sort by date" }));
    await waitFor(() => expect(lastParams().ordering).toBe("-date"));
  });

  it("clears every filter at once, including the search box", async () => {
    renderAt("/transactions?type=income&q=salary&from=2026-01-01");
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date" }));
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });
});

describe("pagination", () => {
  it("shows the range and moves between pages", async () => {
    server({ count: 45 });
    renderAt();
    await pageReady();
    expect(screen.getByText("Showing 1–20 of 45")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastParams()).toMatchObject({ page: 2 }));
    expect(await screen.findByText("Showing 21–40 of 45")).toBeInTheDocument();
  });

  it("handles the short last page", async () => {
    server({ count: 45 });
    renderAt("/transactions?page=3");
    expect(await screen.findByText("Showing 41–45 of 45")).toBeInTheDocument();
    expect(screen.getByText("Page 3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("goes back to page 1 whenever a filter changes (page 3 of one result set means nothing in another)", async () => {
    server({ count: 45 });
    renderAt("/transactions?page=3");
    await pageReady();
    expect(lastParams()).toMatchObject({ page: 3 });
    await userEvent.click(screen.getByRole("radio", { name: "Expenses" }));
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date", type: "expense" }));
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(lastParams()).toMatchObject({ type: "expense", page: 2 }));      // paging keeps the filters
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "Oldest first");
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "date", type: "expense" }));
  });

  it("falls back to page 1 when the requested page does not exist", async () => {
    mock.onGet("/transactions/", { params: { ordering: "-date", page: 9 } }).reply(404, envelope("not_found", "Invalid page."));  // first match wins
    server();
    renderAt("/transactions?page=9");
    await pageReady();
    expect(lastParams()).toEqual({ ordering: "-date" });
  });
});

describe("empty and error states", () => {
  it("invites a first transaction when there are none", async () => {
    server({ list: [] });
    renderAt();
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    await userEvent.click(within(screen.getByText("No transactions yet").closest("div")).getByRole("button", { name: /Add transaction/ }));
    expect(await screen.findByRole("dialog", { name: "Add transaction" })).toBeInTheDocument();
  });

  it("explains an empty search and offers to clear it", async () => {
    server({ list: [] });
    renderAt("/transactions?q=zzz");
    expect(await screen.findByText("No transactions match these filters")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date" }));
  });

  it("shows an error with a retry that recovers", async () => {
    mock.onGet("/transactions/").replyOnce(500, "boom");
    server();
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });
});

describe("adding a transaction", () => {
  const open = async () => {
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Add transaction" }));
    const dialog = await screen.findByRole("dialog", { name: "Add transaction" });
    return { dialog, d: within(dialog) };
  };
  beforeEach(() => server());

  it("starts with sensible defaults and only expense categories", async () => {
    const { d } = await open();
    expect(d.getByRole("radio", { name: "Expense" })).toBeChecked();
    expect(d.getByLabelText("Date")).toHaveValue(todayIn("UTC"));
    expect(d.getByLabelText("Amount (USD)")).toHaveFocus();
    const options = within(d.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Choose a category", "Food", "Rent", "Shopping"]);
  });

  it("switching to income swaps the categories and clears the choice", async () => {
    const { d } = await open();
    await userEvent.selectOptions(d.getByLabelText("Category"), "Food");
    await userEvent.click(d.getByRole("radio", { name: "Income" }));
    expect(d.getByLabelText("Category")).toHaveValue("");
    expect(within(d.getByLabelText("Category")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a category", "Salary", "Freelancing"]);
  });

  it("checks the form before sending and focuses the first problem", async () => {
    const { d } = await open();
    await userEvent.click(d.getByRole("button", { name: "Add transaction" }));
    expect(await d.findByText("Enter an amount.")).toBeInTheDocument();
    expect(d.getByText("Choose a category.")).toBeInTheDocument();
    expect(d.getByText("Add a short description.")).toBeInTheDocument();
    await waitFor(() => expect(d.getByLabelText("Amount (USD)")).toHaveFocus());
    expect(mock.history.post.filter((r) => r.url === "/transactions/")).toHaveLength(0);
  });

  it.each([["12,5", /Use a dot/], ["1.234", /at most 2 decimal/], ["0", /greater than zero/], ["abc", /Enter a number/]])("rejects the amount %s", async (amount, message) => {
    const { d } = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), amount);
    await userEvent.click(d.getByRole("button", { name: "Add transaction" }));
    expect(await d.findByText(message)).toBeInTheDocument();
  });

  it("saves, confirms, reloads the list and returns focus to the button that opened it", async () => {
    mock.onPost("/transactions/").reply(201, tx({ id: 9 }));
    const { dialog, d } = await open();
    const before = listCalls().length;
    await userEvent.type(d.getByLabelText("Amount (USD)"), "250.50");
    await userEvent.selectOptions(d.getByLabelText("Category"), "Food");
    await userEvent.type(d.getByLabelText("Description"), "  Groceries ");
    await userEvent.selectOptions(d.getByLabelText("Payment method"), "UPI");
    await userEvent.click(d.getByRole("button", { name: "Add transaction" }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(JSON.parse(mock.history.post.find((r) => r.url === "/transactions/").data)).toEqual({
      type: "expense", category: 1, amount: "250.50", description: "Groceries", date: todayIn("UTC"), payment_method: "upi", notes: "" });
    expect(await screen.findByText("Transaction added")).toBeInTheDocument();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(screen.getByRole("button", { name: "Add transaction" })).toHaveFocus();
  });

  it("puts the server's validation messages next to the right fields and stays open", async () => {
    mock.onPost("/transactions/").reply(400, envelope("validation_error", "Invalid input.", { category: ["Invalid category."], description: ["Server says no."] }));
    const { dialog, d } = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "5");
    await userEvent.selectOptions(d.getByLabelText("Category"), "Food");
    await userEvent.type(d.getByLabelText("Description"), "x");
    await userEvent.click(d.getByRole("button", { name: "Add transaction" }));
    expect(await d.findByText("Server says no.")).toBeInTheDocument();
    expect(d.getByText("Invalid category.")).toBeInTheDocument();
    expect(dialog).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Add transaction" })).toBeEnabled();
  });

  it("shows an unexpected failure inside the dialog and keeps what was typed", async () => {
    mock.onPost("/transactions/").reply(500, "boom");
    const { d } = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "5");
    await userEvent.selectOptions(d.getByLabelText("Category"), "Food");
    await userEvent.type(d.getByLabelText("Description"), "Lunch");
    await userEvent.click(d.getByRole("button", { name: "Add transaction" }));
    expect(await d.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    expect(d.getByLabelText("Description")).toHaveValue("Lunch");
  });

  it.each([
    ["Cancel", (d) => userEvent.click(d.getByRole("button", { name: "Cancel" }))],
    ["Escape", () => userEvent.keyboard("{Escape}")],
    ["the close button", (d) => userEvent.click(d.getByRole("button", { name: "Close" }))],
  ])("closes with %s without saving anything", async (_name, close) => {
    const { dialog, d } = await open();
    await close(d);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(mock.history.post.filter((r) => r.url === "/transactions/")).toHaveLength(0);
  });

  it("keeps Tab inside the dialog and locks page scrolling while open", async () => {
    const { d } = await open();
    expect(document.body.style.overflow).toBe("hidden");
    d.getByRole("button", { name: "Add transaction" }).focus();
    await userEvent.tab();
    expect(d.getByRole("button", { name: "Close" })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(d.getByRole("button", { name: "Add transaction" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.body.style.overflow).toBe(""));
  });
});

describe("editing a transaction", () => {
  beforeEach(() => server());

  it("starts from the saved values and sends the changes", async () => {
    mock.onPatch("/transactions/1/").reply(200, tx({ description: "Weekly groceries" }));
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Edit Groceries" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit transaction" }));
    expect(d.getByLabelText("Amount (USD)")).toHaveValue("250.50");
    expect(d.getByLabelText("Category")).toHaveValue("1");
    expect(d.getByLabelText("Description")).toHaveValue("Groceries");
    expect(d.getByLabelText("Date")).toHaveValue("2026-03-10");
    expect(d.getByLabelText("Payment method")).toHaveValue("upi");
    await userEvent.clear(d.getByLabelText("Description"));
    await userEvent.type(d.getByLabelText("Description"), "Weekly groceries");
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Transaction updated")).toBeInTheDocument();
    expect(JSON.parse(mock.history.patch[0].data)).toMatchObject({ description: "Weekly groceries", amount: "250.50", category: 1 });
  });
});

describe("deleting a transaction", () => {
  beforeEach(() => server());

  it("asks first, showing what will be deleted", async () => {
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Delete Groceries" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Delete this transaction?" }));
    expect(dialog.getByText("Groceries")).toBeInTheDocument();
    expect(dialog.getByText("$250.50 · Mar 10, 2026")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Cancel" })).toHaveFocus();     // the safe choice is focused first
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(mock.history.delete).toHaveLength(0);
  });

  it("deletes after confirmation and refreshes", async () => {
    mock.onDelete("/transactions/1/").reply(204);
    renderAt();
    await pageReady();
    const before = listCalls().length;
    await userEvent.click(screen.getByRole("button", { name: "Delete Groceries" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Transaction deleted")).toBeInTheDocument();
    expect(mock.history.delete).toHaveLength(1);
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
  });

  it("reports a failure and leaves everything in place", async () => {
    mock.onDelete("/transactions/1/").reply(500, "boom");
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Delete Groceries" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("steps back a page when the last row of a later page is deleted", async () => {
    server({ list: [tx()], count: 21 });
    mock.onDelete("/transactions/1/").reply(204);
    renderAt("/transactions?page=2");
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Delete Groceries" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(lastParams()).toEqual({ ordering: "-date" }));
  });
});

describe("exporting", () => {
  it("downloads a CSV of the current filters, not just the visible page", async () => {
    server({ count: 45 });
    mock.onGet("/transactions/export/").reply(200, new Blob(["Date,Type\n"]), { "content-disposition": 'attachment; filename="spendwise-transactions-2026-03-10.csv"' });
    const created = vi.fn(() => "blob:x");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    let downloaded;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () { downloaded = this.download; });
    renderAt("/transactions?type=expense&q=food&page=2");
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText("Your CSV is downloading")).toBeInTheDocument();
    const request = mock.history.get.find((r) => r.url === "/transactions/export/");
    expect(request.params).toEqual({ ordering: "-date", search: "food", type: "expense" });    // filters yes, page no
    expect(request.responseType).toBe("blob");
    expect(created).toHaveBeenCalledTimes(1);
    expect(downloaded).toBe("spendwise-transactions-2026-03-10.csv");
  });

  it("tells you when the export fails", async () => {
    server();
    mock.onGet("/transactions/export/").reply(500, new Blob(["x"]));
    renderAt();
    await pageReady();
    await userEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
  });
});
