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
const goal = (id, over = {}) => ({ id, name: "Summer vacation", target_amount: "2400.00", target_date: "2027-04-22", saved_amount: "900.00", remaining_amount: "1500.00",
  percent_complete: 37.5, status: "active", days_left: 120, required_monthly: "380.47", on_track: true, created_at: "2026-09-01T00:00:00Z", updated_at: "2026-09-01T00:00:00Z", ...over });
const VACATION = goal(1);
const EMERGENCY = goal(2, { name: "Emergency fund", target_amount: "6000.00", saved_amount: "1200.00", remaining_amount: "4800.00", percent_complete: 20.0, days_left: 365, required_monthly: "400.00", on_track: false });
const LAPTOP = goal(3, { name: "New laptop", target_amount: "1200.00", saved_amount: "1200.00", remaining_amount: "0.00", percent_complete: 100.0, status: "completed", target_date: null, days_left: null, required_monthly: null, on_track: null });
const LATE = goal(4, { name: "Old plan", status: "overdue", target_date: "2026-12-01", days_left: -3, required_monthly: null, on_track: null });
const SUMMARY = { total_goals: 3, active: 2, completed: 1, overdue: 0, total_target: "9600.00", total_saved: "5500.00" };
const contrib = (id, amount, date, note = "") => ({ id, amount, date, note, created_at: "2026-12-01T00:00:00Z" });

let mock, S;
const calls = (method, matcher) => mock.history[method].filter((r) => (matcher instanceof RegExp ? matcher.test(r.url) : r.url === matcher));
const listParams = () => calls("get", "/goals/").at(-1)?.params;
const unreadCalls = () => calls("get", "/notifications/unread-count/").length;

function server(over = {}) {
  S = { goals: [VACATION, EMERGENCY, LAPTOP], summary: SUMMARY, contribs: { 1: [contrib(11, "250.00", "2026-12-11", "Monthly saving"), contrib(12, "300.00", "2026-11-10")] }, ...over };
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, []);
  mock.onGet("/goals/").reply((cfg) => {
    const rows = cfg.params?.status ? S.goals.filter((g) => g.status === cfg.params.status) : S.goals;
    return [200, { count: S.count ?? rows.length, next: null, previous: null, results: rows }];
  });
  mock.onGet("/goals/summary/").reply(() => [200, S.summary]);
  mock.onGet(/\/goals\/(\d+)\/contributions\/$/).reply((cfg) => {
    const list = S.contribs[Number(cfg.url.match(/goals\/(\d+)/)[1])] ?? [];
    return [200, { count: S.contribCount ?? list.length, next: null, previous: null, results: list }];
  });
}
/** What the real server does after a change: remember it, so the page's follow-up reload sees the same thing. */
const remember = (updated) => { S.goals = S.goals.map((g) => (g.id === updated.id ? updated : g)); return updated; };
const renderAt = (path = "/goals") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);
const card = (name) => within(screen.getByRole("heading", { name }).closest(".rounded-xl"));
const ready = () => screen.findByRole("heading", { name: "Summer vacation" });

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("the cards", () => {
  it("shows progress, amounts and how the goal is doing", async () => {
    server();
    renderAt();
    await ready();
    const v = card("Summer vacation");
    expect(v.getByRole("progressbar", { name: "Summer vacation progress" })).toHaveAttribute("aria-valuenow", "37");     // rounded down
    expect(v.getByText("$900.00")).toBeInTheDocument();
    expect(v.getByText("saved of $2,400.00")).toBeInTheDocument();
    expect(v.getByText("$1,500.00 to go")).toBeInTheDocument();
    expect(v.getByText("On track")).toBeInTheDocument();
    expect(v.getByText("Target Apr 22, 2027 · 120 days left")).toBeInTheDocument();
    expect(v.getByText("Save $380.47 a month to finish on time.")).toBeInTheDocument();
    expect(card("Emergency fund").getByText("Behind schedule")).toBeInTheDocument();
  });

  it("celebrates a reached goal and no longer offers to add to it", async () => {
    server();
    renderAt();
    await ready();
    const l = card("New laptop");
    expect(l.getByText("Reached")).toBeInTheDocument();
    expect(l.getByText("You've reached this goal.")).toBeInTheDocument();
    expect(l.queryByRole("button", { name: /Add contribution/ })).not.toBeInTheDocument();
    expect(l.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("says plainly when a goal is overdue, and when it has no date", async () => {
    server({ goals: [LATE, goal(5, { name: "Someday", target_date: null, days_left: null, required_monthly: null, on_track: null })] });
    renderAt();
    await screen.findByRole("heading", { name: "Old plan" });
    expect(card("Old plan").getByText("Overdue")).toBeInTheDocument();
    expect(card("Old plan").getByText("The target date passed 3 days ago.")).toBeInTheDocument();
    expect(card("Someday").getByText("No deadline")).toBeInTheDocument();
    expect(card("Someday").getByText(/Add one to see how much to save each month/)).toBeInTheDocument();
  });

  it("summarises everything saved, with counts and a bar", async () => {
    server();
    renderAt();
    await ready();
    expect(await screen.findByText("Saved across all goals")).toBeInTheDocument();
    expect(screen.getByText("$5,500.00", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText("2 active · 1 reached")).toBeInTheDocument();
    expect(screen.getByText("57.3%")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Total saved across goals" })).toHaveAttribute("aria-valuenow", "57");
  });

  it("mentions overdue goals in the summary only when there are some", async () => {
    server({ summary: { ...SUMMARY, overdue: 2 } });
    renderAt();
    expect(await screen.findByText("2 active · 1 reached · 2 overdue")).toBeInTheDocument();
  });
});

describe("filtering and empty states", () => {
  it("filters by status through the address", async () => {
    server({ goals: [VACATION, LAPTOP] });
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("radio", { name: "Reached" }));
    await waitFor(() => expect(listParams()).toMatchObject({ status: "completed" }));
    expect(await screen.findByRole("heading", { name: "New laptop" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Summer vacation" })).not.toBeInTheDocument();
  });

  it("reads the filter from the address and ignores nonsense", async () => {
    server();
    renderAt("/goals?status=overdue");
    await screen.findByText("No goals here");
    expect(screen.getByRole("radio", { name: "Overdue" })).toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Show all goals" }));
    await waitFor(() => expect(listParams()).not.toHaveProperty("status"));
  });

  it("invites a first goal when there are none", async () => {
    server({ goals: [], summary: { ...SUMMARY, total_goals: 0 } });
    renderAt();
    await userEvent.click(await screen.findByRole("button", { name: "Create your first goal" }));
    expect(await screen.findByRole("dialog", { name: "New savings goal" })).toBeInTheDocument();
  });

  it("shows an error with a retry that recovers", async () => {
    mock.onGet("/goals/").replyOnce(500, "boom");
    server();
    renderAt();
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await ready()).toBeInTheDocument();
  });
});

describe("creating and editing a goal", () => {
  const open = async () => {
    await userEvent.click(screen.getByRole("button", { name: "New goal" }));
    return within(await screen.findByRole("dialog", { name: "New savings goal" }));
  };

  it("checks the form before sending", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Target amount (USD)"), "12,5");
    fireEvent.change(d.getByLabelText("Target date"), { target: { value: "2020-01-01" } });
    await userEvent.click(d.getByRole("button", { name: "Create goal" }));
    expect(await d.findByText("Give your goal a name.")).toBeInTheDocument();
    expect(d.getByText(/Use a dot for decimals/)).toBeInTheDocument();
    expect(d.getByText("Choose today or a later date.")).toBeInTheDocument();
    expect(d.getByLabelText("Target date")).toHaveAttribute("min", TODAY);
    await waitFor(() => expect(d.getByLabelText("Goal name")).toHaveFocus());
    expect(calls("post", "/goals/")).toHaveLength(0);
  });

  it("creates a goal with and without a date, then refreshes the list and totals", async () => {
    mock.onPost("/goals/").reply(201, goal(9));
    server();
    renderAt();
    await ready();
    const summaryBefore = calls("get", "/goals/summary/").length;
    let d = await open();
    await userEvent.type(d.getByLabelText("Goal name"), "  Bike ");
    await userEvent.type(d.getByLabelText("Target amount (USD)"), "800");
    await userEvent.click(d.getByRole("button", { name: "Create goal" }));
    expect(await screen.findByText("Goal created")).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/goals/")[0].data)).toEqual({ name: "Bike", target_amount: "800", target_date: null });
    await waitFor(() => expect(calls("get", "/goals/summary/").length).toBeGreaterThan(summaryBefore));

    d = await open();
    await userEvent.type(d.getByLabelText("Goal name"), "Trip");
    await userEvent.type(d.getByLabelText("Target amount (USD)"), "1500.50");
    fireEvent.change(d.getByLabelText("Target date"), { target: { value: "2999-01-01" } });
    await userEvent.click(d.getByRole("button", { name: "Create goal" }));
    await waitFor(() => expect(calls("post", "/goals/")).toHaveLength(2));
    expect(JSON.parse(calls("post", "/goals/")[1].data)).toEqual({ name: "Trip", target_amount: "1500.50", target_date: "2999-01-01" });
  });

  it("shows the server's explanation next to the field, and keeps what was typed", async () => {
    mock.onPost("/goals/").reply(400, envelope("validation_error", "Invalid input.", { name: ["You already have a goal with this name."] }));
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Goal name"), "Summer vacation");
    await userEvent.type(d.getByLabelText("Target amount (USD)"), "100");
    await userEvent.click(d.getByRole("button", { name: "Create goal" }));
    expect(await d.findByText("You already have a goal with this name.")).toBeInTheDocument();
    expect(d.getByLabelText("Goal name")).toHaveValue("Summer vacation");
    expect(d.getByRole("button", { name: "Create goal" })).toBeEnabled();
  });

  it("edits a goal from its saved values", async () => {
    mock.onPatch("/goals/1/").reply(200, goal(1, { name: "Holiday" }));
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Edit Summer vacation" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit goal" }));
    expect(d.getByLabelText("Goal name")).toHaveValue("Summer vacation");
    expect(d.getByLabelText("Target amount (USD)")).toHaveValue("2400.00");
    expect(d.getByLabelText("Target date")).toHaveValue("2027-04-22");
    await userEvent.clear(d.getByLabelText("Goal name"));
    await userEvent.type(d.getByLabelText("Goal name"), "Holiday");
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Goal updated")).toBeInTheDocument();
    expect(JSON.parse(calls("patch", "/goals/1/")[0].data)).toEqual({ name: "Holiday", target_amount: "2400.00", target_date: "2027-04-22" });
  });

  it("lets you rename an overdue goal without touching its (past) date", async () => {
    mock.onPatch("/goals/4/").reply(200, LATE);
    server({ goals: [LATE] });
    renderAt();
    await screen.findByRole("heading", { name: "Old plan" });
    await userEvent.click(screen.getByRole("button", { name: "Edit Old plan" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit goal" }));
    await userEvent.type(d.getByLabelText("Goal name"), " 2");
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Goal updated")).toBeInTheDocument();
    expect(d.queryByText("Choose today or a later date.")).not.toBeInTheDocument();
  });
});

describe("adding to a goal", () => {
  const open = async (name = "Summer vacation") => {
    await userEvent.click(screen.getByRole("button", { name: `Add contribution to ${name}` }));
    return within(await screen.findByRole("dialog", { name: "Add contribution" }));
  };

  it("starts today, cannot be dated later, and says how much is left", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    expect(d.getByText("Summer vacation: $1,500.00 to go")).toBeInTheDocument();
    expect(d.getByLabelText("Date")).toHaveValue(TODAY);
    expect(d.getByLabelText("Date")).toHaveAttribute("max", TODAY);
    expect(d.getByLabelText("Amount (USD)")).toHaveFocus();
  });

  it("checks the amount and date before sending", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    expect(await d.findByText("Enter an amount.")).toBeInTheDocument();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "5");
    fireEvent.change(d.getByLabelText("Date"), { target: { value: "2999-01-01" } });
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    expect(await d.findByText("A contribution can't be dated in the future.")).toBeInTheDocument();
    expect(calls("post", /contributions/)).toHaveLength(0);
  });

  it("updates the card at once, refreshes the totals and the badge, and leaves the note out when empty", async () => {
    mock.onPost("/goals/1/contributions/").reply(() => [201, { contribution: contrib(99, "250.00", TODAY), goal: remember(goal(1, { saved_amount: "1150.00", remaining_amount: "1250.00", percent_complete: 47.9 })) }]);
    server();
    renderAt();
    await ready();
    const unreadBefore = unreadCalls();
    const d = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "250");
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    expect(await screen.findByText("Contribution added")).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/goals/1/contributions/")[0].data)).toEqual({ amount: "250", date: TODAY });
    expect(card("Summer vacation").getByText("$1,150.00")).toBeInTheDocument();
    expect(card("Summer vacation").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "47");
    await waitFor(() => expect(unreadCalls()).toBeGreaterThan(unreadBefore));
  });

  it("sends the note when there is one", async () => {
    mock.onPost("/goals/1/contributions/").reply(201, { contribution: contrib(99, "5.00", TODAY, "Bonus"), goal: VACATION });
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "5");
    await userEvent.type(d.getByLabelText("Note"), " Bonus ");
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    await screen.findByText("Contribution added");
    expect(JSON.parse(calls("post", "/goals/1/contributions/")[0].data)).toMatchObject({ amount: "5", note: "Bonus" });
  });

  it("congratulates you when the contribution completes the goal", async () => {
    mock.onPost("/goals/1/contributions/").reply(() => [201, { contribution: contrib(99, "1500.00", TODAY), goal: remember(goal(1, { saved_amount: "2400.00", remaining_amount: "0.00", percent_complete: 100.0, status: "completed", required_monthly: null, on_track: null })) }]);
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "1500");
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    expect(await screen.findByText("You reached your goal: Summer vacation")).toBeInTheDocument();
    expect(card("Summer vacation").getByText("Reached")).toBeInTheDocument();
    expect(card("Summer vacation").queryByRole("button", { name: /Add contribution/ })).not.toBeInTheDocument();
  });

  it("shows a server refusal in the dialog without losing the amount", async () => {
    mock.onPost("/goals/1/contributions/").reply(400, envelope("validation_error", "Invalid input.", { date: ["A contribution cannot be dated in the future."] }));
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.type(d.getByLabelText("Amount (USD)"), "7");
    await userEvent.click(d.getByRole("button", { name: "Add contribution" }));
    expect(await d.findByText("A contribution cannot be dated in the future.")).toBeInTheDocument();
    expect(d.getByLabelText("Amount (USD)")).toHaveValue("7");
  });
});

describe("contribution history", () => {
  const open = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Contributions for Summer vacation" }));
    return within(await screen.findByRole("dialog", { name: "Summer vacation: contributions" }));
  };

  it("lists what was added, newest first as the server orders it", async () => {
    server();
    renderAt();
    await ready();
    const d = await open();
    expect(d.getByText("$900.00 saved of $2,400.00")).toBeInTheDocument();
    const items = (await d.findAllByRole("listitem")).map((li) => li.textContent);
    expect(items[0]).toContain("Monthly saving");
    expect(items[0]).toContain("Dec 11, 2026");
    expect(items[0]).toContain("$250.00");
    expect(items[1]).toContain("Contribution");                       // no note: a plain label instead of a blank
  });

  it("removes a mistaken contribution only after asking, and updates the goal", async () => {
    mock.onDelete("/goals/1/contributions/11/").reply(() => { S.contribs[1] = S.contribs[1].filter((c) => c.id !== 11); return [200, remember(goal(1, { saved_amount: "650.00", remaining_amount: "1750.00", percent_complete: 27.0 }))]; });
    server();
    renderAt();
    await ready();
    const d = await open();
    await userEvent.click(await d.findByRole("button", { name: "Remove contribution of $250.00 on Dec 11, 2026" }));
    expect(d.getByText("Remove this?")).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Keep" }));
    expect(calls("delete", /contributions/)).toHaveLength(0);
    await userEvent.click(d.getByRole("button", { name: "Remove contribution of $250.00 on Dec 11, 2026" }));
    await userEvent.click(d.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Contribution removed")).toBeInTheDocument();
    expect(calls("delete", /contributions\/11/)).toHaveLength(1);
    await waitFor(() => expect(card("Summer vacation").getByText("$650.00")).toBeInTheDocument());
  });

  it("says so when nothing has been added yet", async () => {
    server({ contribs: {} });
    renderAt();
    await ready();
    await open();
    expect(await screen.findByText("Nothing added yet")).toBeInTheDocument();
  });

  it("pages through a long history", async () => {
    server({ contribCount: 20 });
    renderAt();
    await ready();
    const d = await open();
    expect(await d.findByText("Showing 1–8 of 20")).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(calls("get", /contributions\/$/).at(-1).params).toMatchObject({ page: 2, page_size: 8 }));
  });
});

describe("deleting a goal", () => {
  it("asks first, then deletes and refreshes", async () => {
    mock.onDelete("/goals/2/").reply(204);
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Delete Emergency fund" }));
    const d = within(await screen.findByRole("dialog", { name: "Delete this goal?" }));
    expect(d.getByText("Emergency fund")).toBeInTheDocument();
    expect(d.getByText("$1,200.00 saved of $6,000.00")).toBeInTheDocument();
    expect(d.getByText(/contribution history is deleted too/)).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Cancel" }));
    expect(calls("delete", "/goals/2/")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Delete Emergency fund" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Goal deleted")).toBeInTheDocument();
    expect(calls("delete", "/goals/2/")).toHaveLength(1);
  });

  it("reports a failed delete and leaves the goal alone", async () => {
    mock.onDelete("/goals/2/").reply(500, "boom");
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Delete Emergency fund" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText(/Something went wrong on our side/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Emergency fund" })).toBeInTheDocument();
  });
});
