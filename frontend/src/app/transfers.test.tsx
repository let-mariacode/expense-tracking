import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBackend, testWallet } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const cash = { ...testWallet, id: "wallet-2", name: "Cash" };

const tx = (id: string, walletId: string, amount: string, description: string) => ({
  id,
  wallet_id: walletId,
  occurred_at: "2026-12-01T10:00:00.000Z",
  source: "manual",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description,
  merchant_name: null,
  category_id: null,
  transfer_transaction_id: null,
});

beforeEach(() => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet, cash];

  backend.transactions = [
    tx("out", testWallet.id, "-500.00", "To cash"),
    tx("in", cash.id, "500.00", "From card"),
    tx("same-wallet-in", testWallet.id, "5.00", "Cashback"),
    tx("coffee", testWallet.id, "-40.00", "Coffee"),
  ];
});

function renderTransactions() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/transactions"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

const list = async () => within(await screen.findByRole("region", { name: "Transaction list" }));

/** The list row's button for a transaction title. */
async function rowOf(text: string): Promise<HTMLElement> {
  const row = (await (await list()).findByText(text)).closest("li");

  if (!row) throw new Error(`No row for ${text}`);

  return row;
}

/** Selects a row, opens its edit dialog and returns the dialog's queries. */
async function editDialog(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(within(await rowOf(text)).getByRole("button"));
  await user.click(await screen.findByRole("button", { name: "Edit" }));

  return within(await screen.findByRole("dialog"));
}

describe("transfers", () => {
  it("marks two transactions as a transfer, offering only matching ones", async () => {
    const user = renderTransactions();
    const dialog = await editDialog(user, "To cash");

    await user.click(dialog.getByRole("button", { name: "Mark as transfer" }));

    const choose = await dialog.findByLabelText("The other side of the transfer");

    // Money in, in another wallet, not yet a transfer: not the cashback in the same wallet.
    const options = within(choose)
      .getAllByRole("option")
      .map((option) => option.textContent);

    expect(options).toHaveLength(2);
    expect(options[1]).toMatch(/Cash · From card · +.*500.00/);

    await user.selectOptions(choose, "in");
    await user.click(dialog.getByRole("button", { name: "Confirm transfer" }));

    await waitFor(() =>
      expect(backend.lastRequest("PUT", "/api/v1/transactions/out/transfer")?.body).toBe(
        JSON.stringify({ transfer_transaction_id: "in" }),
      ),
    );

    expect(await within(await rowOf("To cash")).findByText(/^Transfer/)).toBeInTheDocument();
    expect(within(await rowOf("From card")).getByText(/^Transfer/)).toBeInTheDocument();

    // The candidate query asked for the opposite direction and unlinked rows only.
    expect(
      backend.transactionQueries.some(
        (q) => q.get("type") === "income" && q.get("transfer") === "unlinked",
      ),
    ).toBe(true);
  });

  it("says so when there is nothing to pair with", async () => {
    backend.transactions = [tx("out", testWallet.id, "-500.00", "To cash")];

    const user = renderTransactions();
    const dialog = await editDialog(user, "To cash");

    await user.click(dialog.getByRole("button", { name: "Mark as transfer" }));

    expect(await dialog.findByText(/No matching transactions found/)).toBeInTheDocument();
    expect(dialog.queryByLabelText("The other side of the transfer")).not.toBeInTheDocument();
  });

  it("unmarks a transfer from either side", async () => {
    backend.transactions = [
      { ...tx("out", testWallet.id, "-500.00", "To cash"), transfer_transaction_id: "in" },
      { ...tx("in", cash.id, "500.00", "From card"), transfer_transaction_id: "out" },
    ];

    const user = renderTransactions();

    expect(within(await rowOf("From card")).getByText(/^Transfer/)).toBeInTheDocument();

    const dialog = await editDialog(user, "From card");

    await user.click(dialog.getByRole("button", { name: "Not a transfer" }));

    await waitFor(() =>
      expect(backend.lastRequest("DELETE", "/api/v1/transactions/in/transfer")).toBeDefined(),
    );

    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Transaction list" })).queryByText(/^Transfer/),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows the reason when the server refuses", async () => {
    // Both sides are in the same wallet as far as the server is concerned.
    backend.transactions = [
      tx("out", testWallet.id, "-500.00", "To cash"),
      tx("in", cash.id, "500.00", "From card"),
    ];

    const user = renderTransactions();
    const dialog = await editDialog(user, "To cash");

    await user.click(dialog.getByRole("button", { name: "Mark as transfer" }));

    const choose = await dialog.findByLabelText("The other side of the transfer");

    // The wallet changes between choosing and confirming.
    backend.transactions = backend.transactions.map((t) => ({ ...t, wallet_id: testWallet.id }));

    await user.selectOptions(choose, "in");
    await user.click(dialog.getByRole("button", { name: "Confirm transfer" }));

    expect(
      await dialog.findByText("The two sides of a transfer must be in different wallets."),
    ).toBeInTheDocument();
  });

  it("says in the delete question that both sides of a transfer go", async () => {
    backend.transactions = backend.transactions.map((t) =>
      t.id === "out"
        ? { ...t, transfer_transaction_id: "in" }
        : t.id === "in"
          ? { ...t, transfer_transaction_id: "out" }
          : t,
    );

    const user = renderTransactions();

    await user.click(within(await rowOf("To cash")).getByRole("button"));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    expect(await screen.findByText(/both sides will be deleted/)).toBeInTheDocument();
  });

  it("asks for the credited amount when the wallets have different currencies", async () => {
    backend.wallets = [testWallet, { ...cash, id: "wallet-3", name: "Dollars", currency: "USD" }];

    const user = renderTransactions();

    await user.click(await screen.findByRole("button", { name: "Add" }));

    const dialog = within(await screen.findByRole("dialog"));

    await user.click(dialog.getByRole("radio", { name: "Transfer" }));
    await user.type(dialog.getByLabelText("Amount"), "4000");
    await user.selectOptions(dialog.getByLabelText("To wallet"), "wallet-3");

    // Without the credited amount nothing is sent.
    await user.click(dialog.getByRole("button", { name: "Create transfer" }));

    expect(
      await dialog.findByText("Enter the amount the other wallet receives"),
    ).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/transactions/quick")).toBe(0);

    await user.type(dialog.getByLabelText("Amount received in USD"), "96.5");
    await user.click(dialog.getByRole("button", { name: "Create transfer" }));
    await waitFor(() => expect(backend.count("POST", "/api/v1/transactions/quick")).toBe(2));

    const bodies = backend.requests
      .filter((r) => r.method === "POST" && r.path === "/api/v1/transactions/quick")
      .map((r) => JSON.parse(r.body ?? "{}"));

    expect(backend.count("PUT", "/api/v1/transactions/new-1/transfer")).toBe(1);
    expect(bodies[0]).toMatchObject({ wallet_id: "wallet-1", amount: "-4000", currency: "UAH" });
    expect(bodies[1]).toMatchObject({ wallet_id: "wallet-3", amount: "96.5", currency: "USD" });
  });
});
