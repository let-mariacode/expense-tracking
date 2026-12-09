import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBackend, testWallet } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(async () => {
  localStorage.clear();

  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = [testWallet];

  backend.transactions = [
    {
      id: "silpo",
      wallet_id: testWallet.id,
      occurred_at: "2026-12-01T10:00:00.000Z",
      source: "import",
      amount: "-40.00",
      currency: "UAH",
      settlement_amount: "-40.00",
      settlement_currency: "UAH",
      description: "SILPO 12",
      merchant_name: null,
      merchant_key: "silpo",
      category_id: null,
      category_source: null,
      transfer_transaction_id: null,
    },
  ];
});

async function chooseCategory() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/transactions"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  const user = userEvent.setup();
  const row = (await screen.findByText("SILPO 12")).closest("li") as HTMLElement;
  const select = within(row).getByRole("combobox");

  await waitFor(() => expect(within(select).getAllByRole("option").length).toBeGreaterThan(1));

  const option = within(select)
    .getAllByRole<HTMLOptionElement>("option")
    .find((candidate) => candidate.closest("optgroup")?.label.includes("Expense"));

  await user.selectOptions(select, option as HTMLOptionElement);

  return { user, row };
}

describe("merchant rules", () => {
  it("asks before making a rule, and makes it only on confirmation", async () => {
    const { user, row } = await chooseCategory();

    const apply = await within(row).findByRole("button", { name: "Apply to this merchant" });

    expect(backend.merchantRules).toHaveLength(0);

    await user.click(apply);
    await waitFor(() => expect(backend.merchantRules).toHaveLength(1));
  });

  it("creates nothing when only this transaction is meant", async () => {
    const { user, row } = await chooseCategory();

    await user.click(await within(row).findByRole("button", { name: "Only this one" }));

    expect(backend.merchantRules).toHaveLength(0);
  });
});
