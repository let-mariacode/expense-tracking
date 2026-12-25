import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const totals = {
  timezone: "Europe/Kyiv",
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
};

beforeEach(() => {
  localStorage.clear();

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));

  backend = fakeBackend();
  backend.hasRefreshCookie = true;

  backend.analyticsSummary = {
    ...totals,
    from: "2026-12-01",
    to: "2026-12-15",
    total_expenses: "200.00",
    total_income: "0.00",
    net: "-200.00",
    expense_count: 1,
    income_count: 0,
    expense_categories: [
      { category_id: "cat-groceries", total: "200.00", percentage: "100.00", count: 1 },
    ],
    income_categories: [],
  };

  backend.analyticsTrends = {
    ...totals,
    from: "2026-11-16",
    to: "2026-12-15",
    interval: "day",
    series: [{ period: "2026-12-10", expenses: "0.00", income: "200.00", net: "200.00" }],
  };
});

afterEach(() => {
  vi.useRealTimers();
});

function renderApp(path = "/") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup({ advanceTimers: () => undefined });
}

const withWallet = () => (backend.wallets = [{ ...testWallet }]);

describe("home page with every wallet archived", () => {
  it("says so and offers to restore, rather than looking like a new account", async () => {
    backend.wallets = [{ ...testWallet, archived: true }];

    renderApp();

    expect(await screen.findByText("All wallets are archived")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Restore / }).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Create a wallet" })).not.toBeInTheDocument();
  });
});

describe("home page", () => {
  it("opens from the Home item and shows the balance, its change and this month's spending", async () => {
    withWallet();

    const user = renderApp("/transactions");

    const nav = await screen.findByRole("navigation", { name: "Main navigation" });

    await user.click(within(nav).getByRole("link", { name: "Home" }));

    const balance = await screen.findByRole("region", { name: "Total balance" });

    expect(within(balance).getByText(/1,000\.00/)).toBeInTheDocument();

    // 800 thirty days ago, 1000 now.
    expect(await within(balance).findByText(/\+25% this month/)).toBeInTheDocument();

    const spending = await screen.findByRole("region", { name: "Spending in December" });

    expect(within(spending).getByText("Groceries")).toBeInTheDocument();
  });

  it("opens the add dialog on the transfer tab", async () => {
    withWallet();

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Transfer" }));

    const dialog = await screen.findByRole("dialog");

    expect(await within(dialog).findByRole("radio", { name: "Transfer" })).toBeChecked();
  });

  it("synchronizes Monobank from the button and then makes it wait", async () => {
    withWallet();
    backend.monobankConnected = true;
    backend.monobankPolls = 5;

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Sync Monobank" }));

    expect(await screen.findByRole("button", { name: /Synchronize in \d+ s/ })).toBeDisabled();

    expect(backend.requests.map((request) => request.path)).toContain(
      "/api/v1/integrations/monobank/sync",
    );
  });

  it("says when the rates behind the converted balances were fetched", async () => {
    withWallet();

    backend.convertWallet = (wallet, currency) => ({
      status: "ok",
      amount: wallet.balance,
      currency,
      rate: "1",
      providers: ["nbu"],
      as_of: "2026-12-15T06:00:00.000Z",
      stale: false,
    });

    renderApp();

    expect(await screen.findByText(/NBU rates updated at 08:00/)).toBeInTheDocument();
  });

  it("asks for a first wallet when there are none", async () => {
    renderApp();

    expect(
      await screen.findByRole("heading", { name: "Create your first wallet" }),
    ).toBeInTheDocument();
  });
});
