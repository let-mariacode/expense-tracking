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
  category_id: null,
  transfer_transaction_id: null,
  ...over,
});

beforeEach(() => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet];

  backend.transactions = [
    tx("shoes", "-1200.00", "Shoes shop"),
    tx("refund", "300.00", "Shop refund"),
    tx("coffee", "-40.00", "Coffee"),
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

async function select(user: ReturnType<typeof userEvent.setup>, title: string) {
  const region = within(await screen.findByRole("region", { name: "Transaction list" }));
  const row = (await region.findByText(title)).closest("li");

  if (!row) throw new Error(`No row for ${title}`);

  await user.click(within(row).getByRole("button"));
}

describe("refund link", () => {
  it("links a refund to a purchase and unlinks it again", async () => {
    const user = renderTransactions();

    await select(user, "Shop refund");
    await user.click(await screen.findByRole("button", { name: "Link to the purchase" }));

    const choose = await screen.findByLabelText("The purchase this refund is for");
    const options = within(choose).getAllByRole("option");

    // Only purchases are offered: the refund itself is not.
    expect(options).toHaveLength(3);
    expect(options[1]?.textContent).toMatch(/Shoes shop/);

    await user.selectOptions(choose, "shoes");
    await user.click(screen.getByRole("button", { name: "Link" }));

    await waitFor(() =>
      expect(backend.lastRequest("PATCH", "/api/v1/transactions/refund")?.body).toBe(
        JSON.stringify({ refund_of: "shoes" }),
      ),
    );

    expect(await screen.findByText(/Shoes shop · .*1,200\.00/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Unlink" }));

    await waitFor(() =>
      expect(backend.lastRequest("PATCH", "/api/v1/transactions/refund")?.body).toBe(
        JSON.stringify({ refund_of: null }),
      ),
    );

    expect(await screen.findByRole("button", { name: "Link to the purchase" })).toBeInTheDocument();
  });

  it("is not offered for a purchase", async () => {
    const user = renderTransactions();

    await select(user, "Coffee");
    await screen.findByRole("button", { name: "Edit" });

    expect(screen.queryByRole("button", { name: "Link to the purchase" })).not.toBeInTheDocument();
  });
});
