import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const summary = {
  from: "2026-12-01",
  to: "2026-12-15",
  timezone: "Europe/Kyiv",
  ai_suggestions: true,
  ai_suggestions_answered: true,
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  total_expenses: "705.00",
  total_income: "1000.00",
  net: "295.00",
  expense_count: 3,
  income_count: 1,
  expense_categories: [
    { category_id: "cat-groceries", total: "500.00", percentage: "70.92", count: 2 },
    { category_id: null, total: "205.00", percentage: "29.08", count: 1 },
  ],
  income_categories: [
    { category_id: "cat-salary", total: "1000.00", percentage: "100.00", count: 1 },
  ],
};

const trends = {
  from: "2026-07-01",
  to: "2026-12-15",
  interval: "month",
  timezone: "Europe/Kyiv",
  ai_suggestions: true,
  ai_suggestions_answered: true,
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  series: [
    { period: "2026-11", expenses: "400.00", income: "900.00", net: "500.00" },
    { period: "2026-12", expenses: "705.00", income: "1000.00", net: "295.00" },
  ],
};

const expense = (id: string, amount: string, description: string) => ({
  id,
  wallet_id: "wallet-1",
  occurred_at: "2026-12-08T10:00:00.000Z",
  source: "manual",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description,
  merchant_name: null,
  merchant_key: null,
  category_id: null,
  category_source: null,
  transfer_transaction_id: null,
});

beforeEach(() => {
  localStorage.clear();

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.analyticsSummary = summary;
  backend.analyticsTrends = trends;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderApp(path = "/analytics") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup({ advanceTimers: () => undefined });
}

const lastQuery = (kind: "summary" | "trends") =>
  backend.requests
    .filter((request) => request.path.startsWith(`/api/v1/analytics/${kind}`))
    .map((request) => Object.fromEntries(new URL(request.path, "http://test").searchParams))
    .at(-1);

function setWidth(layout: "mobile" | "tablet") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width") ? layout === "mobile" : false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

const asked = (kind: "summary" | "trends") =>
  backend.requests
    .filter((request) => request.path.startsWith(`/api/v1/analytics/${kind}`))
    .map((request) => Object.fromEntries(new URL(request.path, "http://test").searchParams));

describe("analytics page", () => {
  it("shows six months in the display currency, with transfers left out", async () => {
    renderApp();

    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();

    expect(
      await screen.findByText("All wallets · amounts converted to hryvnia at the NBU rate"),
    ).toBeInTheDocument();

    expect(lastQuery("trends")).toEqual({
      date_from: "2026-07-01",
      date_to: "2026-12-15",
      display_currency: "UAH",
      exclude_transfers: "true",
      interval: "month",
    });

    expect(asked("summary")).toContainEqual({
      date_from: "2026-12-01",
      date_to: "2026-12-15",
      display_currency: "UAH",
      exclude_transfers: "true",
    });

    expect(asked("summary")).toContainEqual(
      expect.objectContaining({ date_from: "2026-11-01", date_to: "2026-11-30" }),
    );
  });

  it("fills the cards for the selected month", async () => {
    renderApp();

    expect(await screen.findByText("Expenses, December")).toBeInTheDocument();
    expect(screen.getByText("₴705", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("₴1,000", { selector: "span" })).toBeInTheDocument();

    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText("₴47")).toBeInTheDocument();
    expect(screen.getByText("on average over 15 days")).toBeInTheDocument();
  });

  it("reads the month in the chart and asks for the month that is clicked", async () => {
    const user = renderApp();

    await screen.findByText("Expenses, December");

    expect(screen.getByText(/income ₴1k · expenses ₴705 · saved 30%/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Nov" }));

    await waitFor(() =>
      expect(asked("summary")).toContainEqual(
        expect.objectContaining({ date_from: "2026-10-01", date_to: "2026-10-31" }),
      ),
    );

    expect(await screen.findByText("Expenses, November")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nov" })).toHaveAttribute("aria-pressed", "true");
  });

  it("switches the period and asks for that many months", async () => {
    const user = renderApp();

    await screen.findByText("Expenses, December");

    await user.click(screen.getByRole("radio", { name: "Year" }));

    await waitFor(() =>
      expect(lastQuery("trends")).toMatchObject({ date_from: "2026-01-01", interval: "month" }),
    );

    await user.click(screen.getByRole("radio", { name: "All" }));

    await waitFor(() => expect(lastQuery("trends")).toMatchObject({ date_from: "2022-01-01" }));
  });

  it("narrows every figure to one wallet, keeping transfers in its balance", async () => {
    backend.wallets = [{ ...testWallet }];

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "All wallets" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: new RegExp(testWallet.name) }));

    await waitFor(() => expect(lastQuery("summary")).toMatchObject({ wallet_id: testWallet.id }));

    expect(asked("trends")).toContainEqual(
      expect.objectContaining({ wallet_id: testWallet.id, exclude_transfers: "false" }),
    );
  });

  it("lists the share of each category, the rest as Other", async () => {
    renderApp();

    const section = within(await screen.findByRole("region", { name: "Where the money goes" }));

    expect(section.getByText("Groceries")).toBeInTheDocument();
    expect(section.getByText("71%")).toBeInTheDocument();
    expect(section.getByText("Uncategorized")).toBeInTheDocument();
    expect(section.getByText("29%")).toBeInTheDocument();
  });

  it("lists the largest expenses of the month", async () => {
    backend.transactions = [
      expense("a", "-100.00", "Small"),
      expense("b", "-4280.00", "Utilities"),
      expense("c", "500.00", "Refund"),
    ];

    renderApp();

    const section = within(await screen.findByRole("region", { name: "Largest expenses" }));

    expect(await section.findByText("Utilities")).toBeInTheDocument();

    const rows = section.getAllByRole("listitem");

    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("₴4,280");
    expect(section.queryByText("Refund")).not.toBeInTheDocument();
  });

  it("says so when the period has no expenses", async () => {
    backend.transactions = [];

    renderApp();

    const section = within(await screen.findByRole("region", { name: "Largest expenses" }));

    expect(await section.findByText("No expenses in this period yet.")).toBeInTheDocument();
  });

  it("keeps a signed-in user while the server cannot renew the session, then opens", async () => {
    backend.refreshStatus = 429;

    renderApp();

    expect(await screen.findByText("No connection to the server")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log in" })).not.toBeInTheDocument();

    backend.refreshStatus = null;

    expect(
      await screen.findByRole("heading", { name: "Analytics" }, { timeout: 4_000 }),
    ).toBeInTheDocument();
  });

  it("describes the balance chart for screen readers", async () => {
    renderApp();

    expect(
      await screen.findByRole("img", { name: /Total balance at the end of each month/ }),
    ).toBeInTheDocument();
  });

  it("uses the display currency chosen on the profile page", async () => {
    const user = renderApp("/profile");

    await screen.findByRole("option", { name: "USD" });

    await user.selectOptions(screen.getByLabelText("Show in"), "USD");
    await user.click(screen.getByRole("link", { name: "Analytics" }));

    await waitFor(() => expect(lastQuery("summary")).toMatchObject({ display_currency: "USD" }));
  });

  it("says plainly which transactions are not counted", async () => {
    backend.analyticsSummary = {
      ...summary,
      unconverted: {
        count: 3,
        by_currency: [{ currency: "USD", count: 3, reason: "not_published" }],
      },
    };

    renderApp();

    const notice = await screen.findByText("Transactions not included in these totals: 3");

    expect(notice.closest("output")).toHaveTextContent("USD: 3");
    expect(notice.closest("output")).toHaveTextContent(/another day's rate/);
  });

  it("shows an empty state when there is nothing in the range", async () => {
    backend.analyticsTrends = { ...trends, series: [] };

    renderApp();

    expect(await screen.findByText("No data for analytics yet")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Import statement" })).toHaveAttribute(
      "href",
      "/imports",
    );
  });

  it("offers a retry when loading fails", async () => {
    backend.analyticsSummary = null;

    renderApp();

    expect(await screen.findByText(/Could not load analytics/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("is reachable from the navigation", async () => {
    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("link", { name: "Analytics" }));

    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();
  });

  it("keeps only the two main cards and the three sections on mobile", async () => {
    setWidth("mobile");

    renderApp();

    expect(await screen.findByText("Expenses, December")).toBeInTheDocument();
    expect(screen.queryByText("Savings rate")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Largest expenses" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nov" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Where the money goes" })).toBeInTheDocument();
  });
});
