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
import { presetRange } from "@/pages/analytics/range";
import { todayIn } from "@/utils/dates";

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const TODAY = todayIn("UTC");
const DEFAULT = presetRange("6m", TODAY);

const FIXTURE = {
  ie: { results: [
    { month: "2026-10", income: "4000.00", expenses: "2500.50", savings: "1499.50" },
    { month: "2026-11", income: "4200.25", expenses: "3000.00", savings: "1200.25" },
    { month: "2026-12", income: "1000.00", expenses: "1500.00", savings: "-500.00" }] },
  cat: { total: "7000.50", type: "expense", results: [
    { category: { id: 8, name: "Rent", icon: "home", color: "#14B8A6" }, total: "4000.00", count: 3, percent: 57.1 },
    { category: { id: 1, name: "Food", icon: "utensils", color: "#F97316" }, total: "1500.50", count: 40, percent: 21.4 },
    { category: { id: 3, name: "Shopping", icon: "bag", color: "#EC4899" }, total: "1500.00", count: 5, percent: 21.4 }] },
  week: { results: [{ week_start: "2026-12-07", income: "0.00", expenses: "300.00" }, { week_start: "2026-12-14", income: "0.00", expenses: "450.50" }] },
  mom: { results: [
    { month: "2026-10", expenses: "2500.50", change_amount: null, change_percent: null },
    { month: "2026-11", expenses: "3000.00", change_amount: "499.50", change_percent: 20.0 },
    { month: "2026-12", expenses: "1500.00", change_amount: "-1500.00", change_percent: -50.0 }] },
  sav: { results: [
    { month: "2026-10", income: "4000.00", expenses: "2500.50", savings: "1499.50", savings_percent: 37.5, cumulative_savings: "1499.50" },
    { month: "2026-11", income: "4200.25", expenses: "3000.00", savings: "1200.25", savings_percent: 28.6, cumulative_savings: "2699.75" },
    { month: "2026-12", income: "1000.00", expenses: "1500.00", savings: "-500.00", savings_percent: -50.0, cumulative_savings: "2199.75" }] },
  ins: { month: "2026-12", results: [
    { id: "budget:overall", type: "budget", severity: "warning", message: "You have spent 85% of your monthly budget.", data: {} },
    { id: "savings:rate", type: "savings", severity: "warning", message: "You've spent more than you earned this month (spending is 150% of income).", data: {} }] },
};
const EMPTY = {
  ie: { results: [{ month: "2026-12", income: "0.00", expenses: "0.00", savings: "0.00" }] }, cat: { total: "0.00", type: "expense", results: [] },
  week: { results: [{ week_start: "2026-12-14", income: "0.00", expenses: "0.00" }] }, mom: { results: [{ month: "2026-12", expenses: "0.00", change_amount: null, change_percent: null }] },
  sav: { results: [{ month: "2026-12", income: "0.00", expenses: "0.00", savings: "0.00", savings_percent: null, cumulative_savings: "0.00" }] }, ins: { month: "2026-12", results: [] },
};
const PATHS = { ie: "/analytics/income-vs-expense/", cat: "/analytics/category-breakdown/", week: "/analytics/weekly-trend/", mom: "/analytics/monthly-comparison/", sav: "/analytics/savings-trend/", ins: "/insights/" };

let mock;
const calls = (key) => mock.history.get.filter((r) => r.url === PATHS[key]);
const last = (key) => calls(key).at(-1)?.params;

function server(data = FIXTURE) {
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, []);
  Object.entries(PATHS).forEach(([key, path]) => mock.onGet(path).reply(() => [200, data[key]]));
}
const renderAt = (path = "/analytics") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const ready = () => screen.findByText("$9,200.25");
const kpi = (label) => within(screen.getByText(label, { selector: "p" }).parentElement);          // the headline card with this label

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("totals", () => {
  it("adds up the period exactly and shows the savings rate", async () => {
    server();
    renderAt();
    await ready();
    expect(kpi("Spending").getByText("$7,000.50")).toBeInTheDocument();
    expect(kpi("Saved").getByText("$2,199.75")).toBeInTheDocument();
    expect(kpi("Saved").getByText("23.9% of income")).toBeInTheDocument();
  });

  it("shows overspending as a negative amount and rate", async () => {
    server({ ...FIXTURE, ie: { results: [{ month: "2026-12", income: "100.00", expenses: "150.00", savings: "-50.00" }] } });
    renderAt();
    await waitFor(() => expect(kpi("Spending").getByText("$150.00")).toBeInTheDocument());
    expect(kpi("Saved").getByText("-$50.00")).toBeInTheDocument();
    expect(kpi("Saved").getByText("−50% of income")).toBeInTheDocument();
  });

  it("does not invent a rate when there is no income", async () => {
    server({ ...FIXTURE, ie: { results: [{ month: "2026-12", income: "0.00", expenses: "20.00", savings: "-20.00" }] } });
    renderAt();
    expect(await screen.findByText("Add income to see your savings rate")).toBeInTheDocument();
  });
});

describe("period", () => {
  it("starts with the last six months and asks every endpoint for exactly that", async () => {
    server();
    renderAt();
    await ready();
    for (const key of ["ie", "cat", "week", "mom", "sav"]) expect(last(key)).toMatchObject({ date_from: DEFAULT.from, date_to: DEFAULT.to });
    expect(last("cat")).toMatchObject({ type: "expense" });
    expect(screen.getByRole("radio", { name: "6 months" })).toBeChecked();
    expect(last("ins")).toEqual({ month: TODAY.slice(0, 7) });
    expect(screen.getByText(/Showing .* to .*\. The first and last months count only the days inside this period\./)).toBeInTheDocument();
  });

  it("switches presets and reloads every chart for the new period", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "3 months" }));
    const three = presetRange("3m", TODAY);
    await waitFor(() => { for (const key of ["ie", "cat", "week", "mom", "sav"]) expect(last(key)).toMatchObject({ date_from: three.from, date_to: three.to }); });
    await userEvent.click(screen.getByRole("radio", { name: "This year" }));
    await waitFor(() => expect(last("ie")).toMatchObject({ date_from: `${TODAY.slice(0, 4)}-01-01` }));
  });

  it("reads the period from the address", async () => {
    server();
    renderAt("/analytics?range=custom&from=2026-01-01&to=2026-02-28");
    await ready();
    expect(last("ie")).toEqual({ date_from: "2026-01-01", date_to: "2026-02-28" });
    expect(last("ins")).toEqual({ month: "2026-02" });                              // insights follow the end of the period
    expect(screen.getByRole("radio", { name: "Custom" })).toBeChecked();
    expect(screen.getByLabelText("From")).toHaveValue("2026-01-01");
    expect(screen.getByLabelText("To")).toHaveValue("2026-02-28");
  });

  it("accepts a valid custom period and sends it", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-02-01" } });
    await waitFor(() => expect(last("ie")).toMatchObject({ date_from: "2026-02-01", date_to: DEFAULT.to }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["a start after the end", { from: "2999-01-01" }, /on or before the end date/],
    ["more than five years", { from: "2010-01-01" }, /5 years or less/],
  ])("explains %s and does not call the API", async (_name, change, message) => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "Custom" }));
    await waitFor(() => expect(screen.getByLabelText("From")).toHaveValue(DEFAULT.from));
    const before = calls("ie").length;
    fireEvent.change(screen.getByLabelText("From"), { target: { value: change.from } });
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(calls("ie")).toHaveLength(before);
  });

  it("ignores an invalid custom period in the address", async () => {
    server();
    renderAt("/analytics?range=custom&from=2026-03-01&to=2026-01-01");
    await ready();
    expect(screen.getByRole("radio", { name: "6 months" })).toBeChecked();
    expect(last("ie")).toMatchObject({ date_from: DEFAULT.from });
  });
});

describe("the cards", () => {
  it("lists spending by category, largest first, with shares", async () => {
    server();
    renderAt();
    await ready();
    const card = within(screen.getByRole("heading", { name: "Spending by category" }).closest("div").parentElement);
    const items = card.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Rent$4,000.00 57.1%", "Food$1,500.50 21.4%", "Shopping$1,500.00 21.4%"]);
    expect(card.getByText("Total spent")).toBeInTheDocument();
    expect(card.getByText("$7,000.50")).toBeInTheDocument();
  });

  it("shows how spending changed month over month, with direction and size", async () => {
    server();
    renderAt();
    await ready();
    const rows = within(screen.getByRole("heading", { name: "Month over month" }).closest("div").parentElement).getAllByRole("row");
    const text = rows.map((r) => r.textContent);
    expect(text[1]).toContain("October 2026");
    expect(text[1]).toContain("$2,500.50");
    expect(text[1]).toContain("–");                                       // nothing to compare the first month with
    expect(text[2]).toContain("+$499.50");
    expect(text[2]).toContain("+20%");
    expect(text[3]).toContain("-$1,500.00");
    expect(text[3]).toContain("−50%");
  });

  it("offers every chart's numbers as a table", async () => {
    server();
    renderAt();
    await ready();
    expect(screen.getAllByText("Show data as a table")).toHaveLength(3);
    const income = within(screen.getByRole("heading", { name: "Income and spending" }).closest("div").parentElement);
    expect(income.getByText("$4,200.25")).toBeInTheDocument();
    expect(income.getByText("-$500.00")).toBeInTheDocument();
    const savings = within(screen.getByRole("heading", { name: "Savings" }).closest("div").parentElement);
    expect(savings.getByText("$2,199.75")).toBeInTheDocument();
    expect(savings.getByText("−50%")).toBeInTheDocument();
  });

  it("describes each chart for screen readers", async () => {
    server();
    renderAt();
    await ready();
    for (const name of [/Bar chart of income and spending/, /Donut chart of spending by category/, /Area chart of spending for each week/, /Chart of money saved each month/]) {
      expect(await screen.findByRole("img", { name })).toBeInTheDocument();
    }
  });

  it("shows the server's insights for the last month of the period", async () => {
    server();
    renderAt();
    await ready();
    expect(screen.getByText("For " + new Date(`${TODAY.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }))).toBeInTheDocument();
    expect(screen.getByText("You have spent 85% of your monthly budget.")).toBeInTheDocument();
    expect(screen.getByText(/spending is 150% of income/)).toBeInTheDocument();
  });
});

describe("failures and empty periods", () => {
  it("lets one failing card fail alone, and recover", async () => {
    mock.onGet(PATHS.week).replyOnce(500, "boom");
    server();
    renderAt();
    await ready();                                                        // everything else loaded
    const card = within(screen.getByRole("heading", { name: "Weekly spending" }).closest("div").parentElement);
    expect(await card.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    expect(kpi("Saved").getByText("$2,199.75")).toBeInTheDocument();             // the rest of the page is unaffected
    expect(screen.getByText("Rent")).toBeInTheDocument();
    await userEvent.click(card.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByRole("img", { name: /Area chart of spending for each week/ })).toBeInTheDocument();
  });

  it("says plainly when a period has no activity", async () => {
    server(EMPTY);
    renderAt();
    expect(await screen.findAllByText("No activity in this period.")).toHaveLength(5);
    expect(screen.getAllByText("$0.00")).toHaveLength(3);
    expect(screen.getByText("Add a few transactions and we'll point out patterns here.")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("export", () => {
  it("downloads a report for the period on screen", async () => {
    server();
    mock.onGet("/analytics/report/export/").reply(200, new Blob(["x"]), { "content-disposition": 'attachment; filename="spendwise-report-a-to-b.csv"' });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    let name;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () { name = this.download; });
    renderAt("/analytics?range=custom&from=2026-01-01&to=2026-02-28");
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Export report" }));
    expect(await screen.findByText("Your report is downloading")).toBeInTheDocument();
    const request = mock.history.get.find((r) => r.url === "/analytics/report/export/");
    expect(request.params).toEqual({ date_from: "2026-01-01", date_to: "2026-02-28" });
    expect(request.responseType).toBe("blob");
    expect(name).toBe("spendwise-report-a-to-b.csv");
  });

  it("reports a failed export", async () => {
    server();
    mock.onGet("/analytics/report/export/").reply(500, new Blob(["x"]));
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Export report" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
  });
});
