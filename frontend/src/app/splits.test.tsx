import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const tx = (
  id: string,
  amount: string,
  description: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  wallet_id: testWallet.id,
  occurred_at: "2026-12-01T10:00:00.000Z",
  source: "monobank",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description,
  merchant_name: null,
  category_id: "cat-home",
  transfer_transaction_id: null,
  merchant_flag: null,
  splits: [],
  ...over,
});

beforeEach(() => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet];

  backend.transactions = [
    tx("rozetka", "-1000.00", "Rozetka", { merchant_flag: "online_store" }),
    tx("liqpay", "-250.00", "LiqPay shop", { merchant_flag: "unclear" }),
    tx("coffee", "-40.00", "Coffee"),
    tx("divided", "-300.00", "Market", {
      splits: [
        { id: "p1", amount: "-200.00", category_id: "cat-home", note: "" },
        { id: "p2", amount: "-100.00", category_id: null, note: "gifts" },
      ],
    }),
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

async function rowOf(text: string): Promise<HTMLElement> {
  const row = (await (await list()).findByText(text)).closest("li");

  if (!row) throw new Error(`No row for ${text}`);

  return row;
}

async function openSplit(user: ReturnType<typeof userEvent.setup>, title: string) {
  await user.click(within(await rowOf(title)).getByRole("button"));

  await user.click(
    await screen.findByRole("button", { name: /^(Split the purchase|Edit the split)$/ }),
  );

  return within(await screen.findByRole("dialog"));
}

describe("highlighting", () => {
  it("marks online and unclear purchases in the list", async () => {
    renderTransactions();

    expect(within(await rowOf("Rozetka")).getByText("Online")).toBeInTheDocument();
    expect(within(await rowOf("LiqPay shop")).getByText("Check merchant")).toBeInTheDocument();
    expect(within(await rowOf("Coffee")).queryByText("Online")).not.toBeInTheDocument();
    expect(within(await rowOf("Coffee")).queryByText("Check merchant")).not.toBeInTheDocument();
  });

  it("filters to the purchases that need a look, and back", async () => {
    const user = renderTransactions();

    await rowOf("Coffee");

    await user.click(screen.getByRole("button", { name: "Needs a look" }));

    await waitFor(() =>
      expect(backend.transactionQueries.some((q) => q.get("flag") === "flagged")).toBe(true),
    );

    await waitFor(() => expect(screen.queryByText("Coffee")).not.toBeInTheDocument());

    expect(await rowOf("Rozetka")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Needs a look" }));

    expect(await rowOf("Coffee")).toBeInTheDocument();
  });

  it("explains the flag in the details", async () => {
    const user = renderTransactions();

    await user.click(within(await rowOf("LiqPay shop")).getByRole("button"));

    expect(await screen.findByText(/The merchant is unclear/)).toBeInTheDocument();
  });
});

describe("splitting", () => {
  it("shows the running remainder and sends the remainder in the original category", async () => {
    const user = renderTransactions();

    const dialog = await openSplit(user, "Rozetka");

    await user.type(dialog.getByLabelText("Amount of part 1"), "600");
    await user.selectOptions(dialog.getByLabelText("Category of part 1"), "cat-groceries");

    expect(dialog.getByText(/₴400.00 stays in/)).toBeInTheDocument();
    expect(dialog.getByText("Assigned: ₴600.00")).toBeInTheDocument();

    await user.click(dialog.getByRole("button", { name: "Save split" }));

    await waitFor(() =>
      expect(backend.lastRequest("PUT", "/api/v1/transactions/rozetka/splits")?.body).toBe(
        JSON.stringify({
          splits: [
            { amount: "-600", category_id: "cat-groceries", note: "" },
            { amount: "-400", category_id: "cat-home", note: "" },
          ],
        }),
      ),
    );
  });

  it("will not save parts that add up to more than the purchase", async () => {
    const user = renderTransactions();

    const dialog = await openSplit(user, "Rozetka");

    await user.type(dialog.getByLabelText("Amount of part 1"), "700");
    await user.type(dialog.getByLabelText("Amount of part 2"), "400");

    expect(dialog.getByText(/over the purchase amount/)).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save split" })).toBeDisabled();
  });

  it("needs a second part", async () => {
    const user = renderTransactions();

    const dialog = await openSplit(user, "Rozetka");

    await user.type(dialog.getByLabelText("Amount of part 1"), "1000");

    expect(dialog.getByRole("button", { name: "Save split" })).toBeDisabled();
    expect(dialog.getByText(/at least two parts/)).toBeInTheDocument();
  });

  it("lists the parts of a divided purchase and can remove the split", async () => {
    const user = renderTransactions();

    expect(within(await rowOf("Market")).getByText("Split ×2")).toBeInTheDocument();

    const dialog = await openSplit(user, "Market");

    expect(dialog.getByLabelText("Amount of part 2")).toHaveValue("100.00");
    expect(dialog.getByLabelText("Note for part 2")).toHaveValue("gifts");

    await user.click(dialog.getByRole("button", { name: "Remove split" }));

    await waitFor(() =>
      expect(backend.lastRequest("DELETE", "/api/v1/transactions/divided/splits")).toBeDefined(),
    );
  });

  it("offers no split for a transfer", async () => {
    backend.transactions = [tx("moved", "-50.00", "Moved", { transfer_transaction_id: "other" })];

    const user = renderTransactions();

    await user.click(within(await rowOf("Moved")).getByRole("button"));

    await screen.findByRole("button", { name: "Edit" });

    expect(screen.queryByRole("button", { name: "Split the purchase" })).not.toBeInTheDocument();
  });
});
