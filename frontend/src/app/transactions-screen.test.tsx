import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const row = (id: string, amount: string, description: string, day: string) => ({
  id,
  wallet_id: testWallet.id,
  occurred_at: `2026-12-${day}T10:00:00.000Z`,
  source: "import",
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

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  localStorage.clear();

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-09T10:00:00Z"));

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet];

  backend.transactions = [
    row("a", "-842.50", "Silpo", "08"),
    row("b", "60971.00", "Salary", "08"),
    row("c", "-1395.00", "Rent", "06"),
  ];
});

const listRegion = () => screen.findByRole("region", { name: "Transaction list" });

function renderApp() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/transactions"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

describe("transactions screen", () => {
  it("groups by day with a total per day and fills the summary from the loaded rows", async () => {
    renderApp();

    const list = within(await listRegion());

    const days = await list.findAllByRole("region");

    expect(days).toHaveLength(2);
    expect(within(days[0] as HTMLElement).getByText("+₴60,128.50")).toBeInTheDocument();
    expect(within(days[1] as HTMLElement).getByText("−₴1,395")).toBeInTheDocument();
    expect(within(days[1] as HTMLElement).getByText("−₴1,395.00")).toBeInTheDocument();

    expect(screen.getAllByText("+₴60,971").length).toBeGreaterThan(0);
    expect(screen.getByText("−₴2,237.50")).toBeInTheDocument();
    expect(screen.getByText("+₴58,733.50")).toBeInTheDocument();
    expect(screen.getByText("Net for the period")).toBeInTheDocument();
  });

  it("starts on the current month, and the summary of that period comes from analytics", async () => {
    backend.analyticsSummary = {
      from: "2026-12-01",
      to: "2026-12-31",
      timezone: "Europe/Kyiv",
      ai_suggestions: true,
      ai_suggestions_answered: true,
      display_currency: "UAH",
      exclude_transfers: true,
      unconverted: { count: 0, by_currency: [] },
      total_expenses: "100.00",
      total_income: "300.00",
      net: "200.00",
      expense_count: 1,
      income_count: 1,
      expense_categories: [],
      income_categories: [],
    };

    renderApp();

    expect(await screen.findByText(/^December 2026 · 3 operations/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1–31 Dec/ })).toBeInTheDocument();

    expect(await screen.findByText("+₴300")).toBeInTheDocument();
    expect(screen.getByText("−₴100")).toBeInTheDocument();

    const query = backend.analyticsQueries.at(-1);

    expect(query?.get("date_from")).toBe("2026-12-01");
    expect(query?.get("date_to")).toBe("2026-12-31");
  });

  it("preselects the first row and shows the one that is picked in the aside", async () => {
    const user = renderApp();

    const aside = within(await screen.findByRole("complementary", { name: "Details" }));

    expect(await aside.findByText("Silpo")).toBeInTheDocument();

    const list = within(screen.getByRole("region", { name: "Transaction list" }));

    await user.click(list.getByText("Rent"));

    expect(await aside.findByText("Rent")).toBeInTheDocument();
    expect(list.getByText("Rent").closest("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("sends the search to the API, and offers a reset when a filter hides everything", async () => {
    const user = renderApp();

    await user.type(await screen.findByRole("searchbox", { name: "Search" }), "zzz");

    await waitFor(() =>
      expect(backend.requests.some((request) => request.path.includes("search=zzz"))).toBe(true),
    );

    await user.clear(screen.getByRole("searchbox", { name: "Search" }));
    await user.click(screen.getByRole("radio", { name: "Income" }));
    await user.click(screen.getByRole("radio", { name: "Expenses" }));

    expect(await within(await listRegion()).findByText("Silpo")).toBeInTheDocument();

    backend.transactions = backend.transactions.filter((item) =>
      String(item.amount).startsWith("-"),
    );

    await user.click(screen.getByRole("radio", { name: "Income" }));

    expect(await screen.findByText("Nothing found")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Reset filters" }));

    expect(await within(await listRegion()).findByText("Silpo")).toBeInTheDocument();
  });

  it("shows the empty state with both ways to add transactions", async () => {
    backend.transactions = [];

    renderApp();

    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();

    for (const link of screen.getAllByRole("link", { name: "Import statement" })) {
      expect(link).toHaveAttribute("href", "/imports");
    }
  });

  it("deletes after the confirmation names the transaction and its wallet", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Delete" }));

    const confirm = within(await screen.findByRole("alertdialog"));

    expect(confirm.getByText(/Silpo.*“Main”|Silpo.*wallet/)).toBeInTheDocument();

    await user.click(confirm.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(backend.count("DELETE", "/api/v1/transactions/a")).toBe(1));
  });

  it("offers to undo a deletion", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Delete" }));

    const confirm = within(await screen.findByRole("alertdialog"));

    await user.click(confirm.getByRole("button", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));

    await waitFor(() => expect(backend.count("POST", "/api/v1/transactions/a/restore")).toBe(1));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument(),
    );
  });
});
