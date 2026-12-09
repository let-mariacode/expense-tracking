import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBackend, testWallet } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

function renderApp(path: string) {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

const eurWallet = {
  ...testWallet,
  id: "wallet-eur",
  name: "Euro",
  currency: "EUR",
  balance: "100.00",
};

const tx = (id: string, description: string) => ({
  id,
  wallet_id: eurWallet.id,
  occurred_at: "2026-11-30T10:00:00.000Z",
  source: "manual",
  amount: "-10.00",
  currency: "EUR",
  settlement_amount: "-10.00",
  settlement_currency: "EUR",
  description,
  merchant_name: null,
  category_id: null,
});

/** The transaction list; the detail panel repeats the selected row, so queries stay inside it. */
const list = async () => within(await screen.findByRole("region", { name: "Transaction list" }));

/** The query string of a recorded request path as an object. */
const query = (path: string | undefined) =>
  Object.fromEntries(new URL(path ?? "", "http://test").searchParams);

const requests = (path: string) =>
  [...backend.requests].filter((request) => request.path.startsWith(path)).map((r) => r.path);

describe("display currency", () => {
  it("defaults to the base currency and asks the API for conversions in it", async () => {
    backend.wallets = [eurWallet];
    backend.transactions = [tx("t1", "Coffee")];

    backend.convertTransaction = (_row, currency) => ({
      status: "ok",
      amount: "-450.00",
      currency,
      rate: "45",
      rate_date: "2026-11-30",
    });

    renderApp("/transactions");

    const row = (await (await list()).findByText("Coffee")).closest("li");

    if (!row) throw new Error("No row");

    expect(await within(row).findByText(/≈.*450\.00/)).toBeInTheDocument();
    // The list asks for the current month (the default period) in the display currency.
    const listRequests = requests("/api/v1/transactions");

    expect(listRequests).toHaveLength(1);
    expect(query(listRequests[0])).toMatchObject({ display_currency: "UAH" });
    expect(Object.keys(query(listRequests[0]))).toEqual(["from", "to", "display_currency"]);
  });

  it("switches the currency for the list and remembers the choice", async () => {
    backend.wallets = [eurWallet];
    backend.transactions = [tx("t1", "Coffee")];

    backend.convertTransaction = (_row, currency) => ({
      status: "ok",
      amount: "-11.00",
      currency,
      rate: "1.1",
      rate_date: "2026-11-30",
    });

    // The display currency is chosen on the profile page, then applies to the list.
    const user = renderApp("/profile");

    const select = await screen.findByLabelText("Show in");

    // The option list arrives with GET /currencies.
    await screen.findByRole("option", { name: "USD" });

    await user.selectOptions(select, "USD");
    await user.click(screen.getByRole("link", { name: "Transactions" }));

    expect(await (await list()).findByText(/≈.*11\.00/)).toBeInTheDocument();
    expect(query(requests("/api/v1/transactions").at(-1))).toMatchObject({
      display_currency: "USD",
    });
    expect(localStorage.getItem("display-currency")).toBe("USD");
  });

  it("shows a rate-unavailable marker with the reason, not a guessed amount", async () => {
    backend.wallets = [eurWallet];
    backend.transactions = [tx("t1", "Coffee")];

    backend.convertTransaction = (_row, currency) => ({
      status: "rate_unavailable",
      currency,
      reason: "not_published",
      missing_currencies: ["EUR"],
    });

    renderApp("/transactions");

    const marker = await (await list()).findByText("Rate to UAH unavailable");

    expect(marker).toHaveAttribute("title", "No official rate exists for this day or currency.");
    expect((await list()).queryByText(/≈/)).not.toBeInTheDocument();
  });

  it("shows nothing extra when the transaction is already in the display currency", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [
      { ...tx("t1", "Tea"), wallet_id: testWallet.id, currency: "UAH", settlement_currency: "UAH" },
    ];

    backend.convertTransaction = (_row, currency) => ({
      status: "ok",
      amount: "-10.00",
      currency,
      rate: "1",
      rate_date: null,
    });

    renderApp("/transactions");

    await (await list()).findByText("Tea");

    expect((await list()).queryByText(/≈/)).not.toBeInTheDocument();
  });

  it("shows wallet balances at current rates with their age, and warns when stale", async () => {
    backend.wallets = [eurWallet];

    backend.convertWallet = (_row, currency) => ({
      status: "ok",
      amount: "4800.00",
      currency,
      rate: "48",
      providers: ["monobank"],
      as_of: "2026-12-02T10:00:00.000Z",
      stale: true,
    });

    renderApp("/wallets");

    expect(await screen.findByText(/≈.*4.?800\.00.*as of/)).toBeInTheDocument();
    expect(screen.getByText(/last known rate from/)).toBeInTheDocument();
  });
});
