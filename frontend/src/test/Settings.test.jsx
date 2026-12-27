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

const device = vi.hoisted(() => ({ tz: "Europe/Berlin" }));
vi.mock("@/utils/timezones", async (importOriginal) => ({ ...(await importOriginal()), deviceTimezone: () => device.tz }));

const USER = { id: 1, email: "jane@example.com", first_name: "Jane", last_name: "Doe", date_joined: "2026-01-01T00:00:00Z", profile: { currency: "USD", timezone: "UTC" } };
const envelope = (code, message, details = null) => ({ error: { code, message, details } });
const cat = (id, name, type, color, is_system) => ({ id, name, type, icon: "tag", color, is_system });
const CATEGORIES = [cat(1, "Food", "expense", "#F97316", true), cat(2, "Rent", "expense", "#14B8A6", true), cat(3, "Pets", "expense", "#EC4899", false),
  cat(11, "Salary", "income", "#10B981", true), cat(12, "Side projects", "income", "#123456", false)];

let mock;
const calls = (method, matcher) => mock.history[method].filter((r) => (matcher instanceof RegExp ? matcher.test(r.url) : r.url === matcher));

function server() {
  mock.onPost("/auth/refresh/").reply(200, { access: "A1" });
  mock.onGet("/auth/me/").reply(200, USER);
  mock.onGet("/auth/csrf/").reply(204);
  mock.onGet("/notifications/unread-count/").reply(200, { count: 0 });
  mock.onGet("/categories/").reply(200, CATEGORIES);
}
const renderAt = (path = "/settings") => render(
  <MemoryRouter initialEntries={[path]}><ThemeProvider><AuthProvider><App /></AuthProvider></ThemeProvider></MemoryRouter>);

beforeEach(() => { mock = new MockAdapter(api); tokenStore.clear(); device.tz = "Europe/Berlin"; document.cookie = "csrftoken=abc; path=/"; });
afterEach(() => { mock.restore(); document.cookie = "csrftoken=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/"; vi.restoreAllMocks(); });

describe("sections", () => {
  it("opens on Profile and switches by address", async () => {
    server();
    renderAt();
    expect(await screen.findByRole("heading", { name: "Profile" })).toBeInTheDocument();
    const nav = within(screen.getByRole("navigation", { name: "Settings sections" }));
    expect(nav.getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(nav.getByRole("link", { name: "Password" }));
    expect(await screen.findByRole("heading", { name: "Password" })).toBeInTheDocument();
    expect(nav.getByRole("link", { name: "Password" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(nav.getByRole("link", { name: "Categories" }));
    expect(await screen.findByRole("heading", { name: "Categories" })).toBeInTheDocument();
  });

  it("falls back to Profile for an unknown section", async () => {
    server();
    renderAt("/settings?tab=nonsense");
    expect(await screen.findByRole("heading", { name: "Profile" })).toBeInTheDocument();
  });

  it("is reachable from the account menu", async () => {
    server();
    renderAt("/budgets");
    await userEvent.click(await screen.findByRole("button", { name: /Account menu/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Settings/ }));
    expect(await screen.findByRole("heading", { name: "Profile" })).toBeInTheDocument();
  });
});

describe("profile", () => {
  const ready = () => screen.findByLabelText("First name");

  it("starts from your details and will not save until something changes", async () => {
    server();
    renderAt();
    expect(await ready()).toHaveValue("Jane");
    expect(screen.getByLabelText("Last name")).toHaveValue("Doe");
    expect(screen.getByLabelText("Currency")).toHaveValue("USD");
    expect(screen.getByLabelText("Timezone")).toHaveValue("UTC");
    expect(screen.getByText("jane@example.com")).toBeInTheDocument();
    expect(screen.getByText(/can't be changed here/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(screen.getByText("No changes to save")).toBeInTheDocument();
  });

  it("saves changes, trims names, and updates the app straight away", async () => {
    mock.onPatch("/auth/me/").reply((cfg) => { const b = JSON.parse(cfg.data); return [200, { ...USER, first_name: b.first_name, last_name: b.last_name, profile: b.profile }]; });
    server();
    renderAt();
    const first = await ready();
    await userEvent.clear(first);
    await userEvent.type(first, "  Janet ");
    await userEvent.selectOptions(screen.getByLabelText("Currency"), "INR");
    await userEvent.selectOptions(screen.getByLabelText("Timezone"), "Asia/Kolkata");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
    expect(JSON.parse(calls("patch", "/auth/me/")[0].data)).toEqual({ first_name: "Janet", last_name: "Doe", profile: { currency: "INR", timezone: "Asia/Kolkata" } });
    expect(screen.getByRole("button", { name: "Account menu for Janet Doe" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();            // saved: nothing pending
  });

  it("warns that changing currency does not convert recorded amounts", async () => {
    server();
    renderAt();
    await ready();
    expect(screen.getByText(/does not convert amounts you've already recorded/)).toBeInTheDocument();
  });

  it("groups timezones by region and always includes your current one", async () => {
    server();
    renderAt();
    await ready();
    const groups = within(screen.getByLabelText("Timezone")).getAllByRole("group").map((g) => g.getAttribute("label"));
    expect(groups[0]).toBe("General");
    expect(groups).toEqual(expect.arrayContaining(["Asia", "Europe", "America"]));
    expect(within(screen.getByLabelText("Timezone")).getByRole("option", { name: "UTC" })).toBeInTheDocument();
  });

  it("offers this device's timezone, only when it differs from the chosen one", async () => {
    server();
    renderAt();
    await ready();
    await userEvent.click(screen.getByRole("button", { name: "Use this device's timezone (Europe/Berlin)" }));
    expect(screen.getByLabelText("Timezone")).toHaveValue("Europe/Berlin");
    expect(screen.queryByRole("button", { name: /Use this device's timezone/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("shows the server's explanation next to the right field and lets you try again", async () => {
    mock.onPatch("/auth/me/").reply(400, envelope("validation_error", "Invalid input.", { profile: { timezone: ["Unknown timezone (use an IANA name like 'Asia/Kolkata')."] } }));
    server();
    renderAt();
    await userEvent.type(await ready(), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/Unknown timezone/)).toBeInTheDocument();
    expect(screen.getByLabelText("Timezone")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("reports an unexpected failure without losing what you typed", async () => {
    mock.onPatch("/auth/me/").reply(500, "boom");
    server();
    renderAt();
    await userEvent.type(await ready(), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    expect(screen.getByLabelText("First name")).toHaveValue("Janex");
  });
});

describe("password", () => {
  const open = async () => { server(); renderAt("/settings?tab=security"); await screen.findByRole("heading", { name: "Password" }); };
  const fill = async (current, next, confirm) => {
    if (current) await userEvent.type(screen.getByLabelText("Current password"), current);
    if (next) await userEvent.type(screen.getByLabelText("New password"), next);
    if (confirm) await userEvent.type(screen.getByLabelText("Confirm new password"), confirm);
    await userEvent.click(screen.getByRole("button", { name: "Change password" }));
  };

  it("checks the form before sending anything", async () => {
    await open();
    await fill();
    expect(await screen.findByText("Enter your current password.")).toBeInTheDocument();
    expect(screen.getByText("Use at least 8 characters.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText("Current password")).toHaveFocus());
    expect(calls("post", "/auth/change-password/")).toHaveLength(0);
  });

  it.each([
    ["old-pass-123", "new-pass-4567", "different-4567", "The two new passwords don't match."],
    ["same-pass-123", "same-pass-123", "same-pass-123", "Choose a password that is different from your current one."],
  ])("rejects %s / %s / %s", async (current, next, confirm, message) => {
    await open();
    await fill(current, next, confirm);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(calls("post", "/auth/change-password/")).toHaveLength(0);
  });

  it("changes the password, clears the form, and keeps this device signed in with the new token", async () => {
    mock.onPost("/auth/change-password/").reply(200, { access: "NEWTOKEN", user: USER });
    await open();
    await fill("old-pass-123", "Brand-new-pass-9", "Brand-new-pass-9");
    expect(await screen.findByText(/Password changed\. Your other devices will be signed out within 10 minutes\./)).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/auth/change-password/")[0].data)).toEqual({ old_password: "old-pass-123", new_password: "Brand-new-pass-9" });
    expect(screen.getByLabelText("Current password")).toHaveValue("");
    expect(screen.getByLabelText("New password")).toHaveValue("");
    await api.get("/auth/me/");                                           // the next request must carry the new token
    expect(calls("get", "/auth/me/").at(-1).headers.Authorization).toBe("Bearer NEWTOKEN");
  });

  it("explains a wrong current password and weak new passwords, next to the fields", async () => {
    mock.onPost("/auth/change-password/").reply(400, envelope("validation_error", "Invalid input.", { old_password: ["Current password is incorrect."], new_password: ["This password is too common.", "This password is entirely numeric."] }));
    await open();
    await fill("wrong-pass-1", "12345678", "12345678");
    expect(await screen.findByText("Current password is incorrect.")).toBeInTheDocument();
    expect(screen.getByText("This password is too common. This password is entirely numeric.")).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toHaveValue("wrong-pass-1");        // nothing was thrown away
  });

  it("tells you plainly when you are being rate limited", async () => {
    mock.onPost("/auth/change-password/").reply(429, envelope("throttled", "Request was throttled."));
    await open();
    await fill("old-pass-123", "Brand-new-pass-9", "Brand-new-pass-9");
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many attempts");
  });
});

describe("categories", () => {
  const open = async () => { server(); renderAt("/settings?tab=categories"); await screen.findByText("Pets"); };
  const group = (name) => within(screen.getByRole("region", { name }));
  const categoryCalls = () => calls("get", "/categories/").length;

  it("lists defaults and custom ones, and lets you change only your own", async () => {
    await open();
    expect(screen.getByRole("heading", { name: /Expense categories/ })).toHaveTextContent("(3)");
    expect(screen.getByRole("heading", { name: /Income categories/ })).toHaveTextContent("(2)");
    expect(group("Expense categories").getAllByText("Default")).toHaveLength(2);          // Food, Rent
    expect(screen.queryByRole("button", { name: "Edit Food" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete Rent" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Pets" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Side projects" })).toBeInTheDocument();
  });

  it("adds a category with a name, a type and a colour, then refreshes every picker", async () => {
    mock.onPost("/categories/").reply(201, cat(20, "Hobbies", "expense", "#14B8A6", false));
    await open();
    const before = categoryCalls();
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    const d = within(await screen.findByRole("dialog", { name: "Add category" }));
    expect(d.getByRole("radio", { name: "Expense" })).toBeChecked();
    expect(d.getByRole("radio", { name: "Indigo" })).toBeChecked();                      // a sensible default colour
    expect(d.getAllByRole("radio", { name: /^[A-Z][a-z]+$/ }).length).toBeGreaterThanOrEqual(12);
    await userEvent.type(d.getByLabelText("Name"), "  Hobbies ");
    await userEvent.click(d.getByRole("radio", { name: "Teal" }));
    await userEvent.click(d.getByRole("button", { name: "Add category" }));
    expect(await screen.findByText("Category added")).toBeInTheDocument();
    expect(JSON.parse(calls("post", "/categories/")[0].data)).toEqual({ name: "Hobbies", color: "#14B8A6", type: "expense" });
    await waitFor(() => expect(categoryCalls()).toBeGreaterThan(before));
  });

  it("can add an income category", async () => {
    mock.onPost("/categories/").reply(201, cat(21, "Royalties", "income", "#6366F1", false));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    const d = within(await screen.findByRole("dialog", { name: "Add category" }));
    await userEvent.click(d.getByRole("radio", { name: "Income" }));
    await userEvent.type(d.getByLabelText("Name"), "Royalties");
    await userEvent.click(d.getByRole("button", { name: "Add category" }));
    await screen.findByText("Category added");
    expect(JSON.parse(calls("post", "/categories/")[0].data)).toMatchObject({ name: "Royalties", type: "income" });
  });

  it("needs a name, and relays the server's duplicate message", async () => {
    mock.onPost("/categories/").reply(400, envelope("validation_error", "Invalid input.", { name: ["An expense category named 'Food' already exists."] }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Add category" }));
    const d = within(await screen.findByRole("dialog", { name: "Add category" }));
    await userEvent.click(d.getByRole("button", { name: "Add category" }));
    expect(await d.findByText("Give the category a name.")).toBeInTheDocument();
    expect(calls("post", "/categories/")).toHaveLength(0);
    await userEvent.type(d.getByLabelText("Name"), "Food");
    await userEvent.click(d.getByRole("button", { name: "Add category" }));
    expect(await d.findByText(/already exists/)).toBeInTheDocument();
    expect(d.getByLabelText("Name")).toHaveValue("Food");
  });

  it("edits the name and colour, but shows the type as fixed", async () => {
    mock.onPatch("/categories/3/").reply(200, cat(3, "Pets & vets", "expense", "#3B82F6", false));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Edit Pets" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit category" }));
    expect(d.getByText("Expense")).toBeInTheDocument();
    expect(d.getByText(/It can't be changed\./)).toBeInTheDocument();
    expect(d.queryByRole("radio", { name: "Income" })).not.toBeInTheDocument();
    expect(d.getByLabelText("Name")).toHaveValue("Pets");
    expect(d.getByRole("radio", { name: "Pink" })).toBeChecked();
    await userEvent.clear(d.getByLabelText("Name"));
    await userEvent.type(d.getByLabelText("Name"), "Pets & vets");
    await userEvent.click(d.getByRole("radio", { name: "Blue" }));
    await userEvent.click(d.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Category updated")).toBeInTheDocument();
    expect(JSON.parse(calls("patch", "/categories/3/")[0].data)).toEqual({ name: "Pets & vets", color: "#3B82F6" });
  });

  it("keeps a colour that is not in the palette selectable", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Edit Side projects" }));
    const d = within(await screen.findByRole("dialog", { name: "Edit category" }));
    expect(d.getByRole("radio", { name: "Current colour" })).toBeChecked();
  });

  it("deletes an unused category after one confirmation", async () => {
    mock.onDelete("/categories/3/").reply(204);
    await open();
    const before = categoryCalls();
    await userEvent.click(screen.getByRole("button", { name: "Delete Pets" }));
    const d = within(await screen.findByRole("dialog", { name: "Delete Pets?" }));
    expect(d.getByText(/Any budget you set for it is deleted with it/)).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Category deleted")).toBeInTheDocument();
    expect(calls("delete", "/categories/3/")[0].params).toBeUndefined();
    await waitFor(() => expect(categoryCalls()).toBeGreaterThan(before));
  });

  it("when a category is in use, says by how much and asks where to move it before deleting", async () => {
    mock.onDelete("/categories/3/").replyOnce(409, envelope("category_in_use", "This category is used by ...", { transactions: 12, recurring: 1 }))
      .onDelete("/categories/3/").reply(204);
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Delete Pets" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    const d = within(await screen.findByRole("dialog", { name: "Pets is in use" }));
    expect(d.getByText(/used by 12 transactions and 1 recurring payment/)).toBeInTheDocument();
    expect(within(d.getByLabelText("Move to")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a category", "Food", "Rent"]);   // same type, not itself
    expect(d.getByRole("button", { name: "Move and delete" })).toBeDisabled();
    await userEvent.selectOptions(d.getByLabelText("Move to"), "Rent");
    await userEvent.click(d.getByRole("button", { name: "Move and delete" }));
    expect(await screen.findByText("Category deleted")).toBeInTheDocument();
    expect(calls("delete", "/categories/3/").map((r) => r.params)).toEqual([undefined, { reassign_to: "2" }]);
  });

  it("uses the singular when one thing is affected", async () => {
    mock.onDelete("/categories/12/").reply(409, envelope("category_in_use", "x", { transactions: 1, recurring: 0 }));
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Delete Side projects" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
    const d = within(await screen.findByRole("dialog", { name: "Side projects is in use" }));
    expect(d.getByText(/used by 1 transaction\. Choose a category to move it to/)).toBeInTheDocument();
    expect(within(d.getByLabelText("Move to")).getAllByRole("option").map((o) => o.textContent)).toEqual(["Choose a category", "Salary"]);
  });

  it("explains a failure inside the dialog and leaves the category alone", async () => {
    mock.onDelete("/categories/3/").reply(500, "boom");
    await open();
    await userEvent.click(screen.getByRole("button", { name: "Delete Pets" }));
    const d = within(await screen.findByRole("dialog"));
    await userEvent.click(d.getByRole("button", { name: "Delete" }));
    expect(await d.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    expect(screen.getByText("Pets")).toBeInTheDocument();
  });

  it("shows an error with a retry if the categories cannot be loaded", async () => {
    mock.onGet("/categories/").replyOnce(500, "boom");        // registered first, so it is used first, once
    server();
    renderAt("/settings?tab=categories");
    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong on our side");
    await userEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("Pets")).toBeInTheDocument();
  });
});
