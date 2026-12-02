import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { fakeBackend, testWallet } from "../test/fake-backend.ts";
import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

beforeEach(() => {
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
});

function renderApp(path: string, language: "en" | "uk" = "en") {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: [path] }),
    language,
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

const sentBody = (method: string, path: string) =>
  JSON.parse(backend.lastRequest(method, path)?.body ?? "null") as unknown;

const existing = (id: string, amount: string, description: string) => ({
  id,
  wallet_id: testWallet.id,
  occurred_at: "2026-11-30T10:00:00.000Z",
  source: "manual",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description,
  merchant_name: null,
  category_id: null,
});

describe("wallets", () => {
  it("creates a wallet from a typed balance with a decimal comma", async () => {
    const user = renderApp("/wallets");

    expect(await screen.findByText(/You have no wallets yet/)).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Cash");
    await user.selectOptions(screen.getByLabelText("Type"), "cash");
    await user.clear(screen.getByLabelText("Initial balance"));
    await user.type(screen.getByLabelText("Initial balance"), "1 500,50");
    await user.click(screen.getByRole("button", { name: "Create wallet" }));

    expect(await screen.findByRole("heading", { name: "Cash" })).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/wallets")).toEqual({
      name: "Cash",
      type: "cash",
      currency: "UAH",
      initial_balance: "1500.50",
    });
  });
});

describe("transactions", () => {
  it("asks for a wallet first", async () => {
    renderApp("/transactions");

    expect(await screen.findByRole("link", { name: "Go to wallets" })).toBeInTheDocument();
  });

  it("sends an expense as a negative decimal string", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");

    await user.type(await screen.findByLabelText("Amount"), "250,5");
    await user.selectOptions(screen.getByLabelText("Category"), "cat-groceries");
    await user.type(screen.getByLabelText("Description"), "Silpo");
    await user.click(screen.getByRole("button", { name: "Add transaction" }));

    expect(await screen.findByText("Silpo")).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/transactions/quick")).toEqual({
      wallet_id: testWallet.id,
      amount: "-250.5",
      currency: "UAH",
      description: "Silpo",
      category_id: "cat-groceries",
    });
    expect(screen.getByLabelText("Amount")).toHaveValue("");
  });

  it("asks what the wallet was charged for another currency", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");
    const currency = await screen.findByLabelText("Currency");

    await waitFor(() => expect(currency).toBeEnabled());
    await user.selectOptions(currency, "USD");
    await user.type(screen.getByLabelText("Amount"), "10");
    await user.click(screen.getByRole("button", { name: "Add transaction" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Enter the amount charged to the wallet");

    await user.type(screen.getByLabelText("Charged to wallet (UAH)"), "415.25");
    await user.click(screen.getByRole("button", { name: "Add transaction" }));

    await waitFor(() =>
      expect(sentBody("POST", "/api/v1/transactions/quick")).toMatchObject({
        amount: "-10",
        currency: "USD",
        settlement_amount: "-415.25",
      }),
    );
  });

  it("rejects a zero amount without sending", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");

    await user.type(await screen.findByLabelText("Amount"), "0");
    await user.click(screen.getByRole("button", { name: "Add transaction" }));

    expect(screen.getByRole("alert")).toHaveTextContent("greater than zero");
    expect(backend.count("POST", "/api/v1/transactions/quick")).toBe(0);
  });

  it("loads more, changes a category inline and deletes after a confirmation", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [existing("t1", "-10.00", "First"), existing("t2", "-20.00", "Second")];
    backend.pageSize = 1;

    const user = renderApp("/transactions");

    expect(await screen.findByText("First")).toBeInTheDocument();
    expect(screen.queryByText("Second")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByText("Second")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Category of First"), "cat-groceries");

    await waitFor(() =>
      expect(sentBody("PATCH", "/api/v1/transactions/t1")).toEqual({
        category_id: "cat-groceries",
      }),
    );

    const row = screen.getByText("First").closest("li");

    if (!row) throw new Error("No row");

    await user.click(within(row).getByRole("button", { name: "Delete" }));

    expect(backend.count("DELETE", "/api/v1/transactions/t1")).toBe(0);

    await user.click(within(row).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("First")).not.toBeInTheDocument());
  });

  it("edits without resending an unchanged date or category", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [existing("t1", "-10.00", "Tea")];

    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const form = screen.getByRole("heading", { name: "Edit transaction" }).closest("li");

    if (!form) throw new Error("No form");

    await user.clear(within(form).getByLabelText("Amount"));
    await user.type(within(form).getByLabelText("Amount"), "12");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sentBody("PATCH", "/api/v1/transactions/t1")).toEqual({
        wallet_id: testWallet.id,
        amount: "-12",
        currency: "UAH",
        description: "Tea",
      }),
    );
  });

  it("filters through the API", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");

    await user.selectOptions(await screen.findByLabelText("Filter by type"), "income");

    expect(await screen.findByText("No transactions match these filters.")).toBeInTheDocument();
    expect(backend.count("GET", "/api/v1/transactions?type=income&display_currency=UAH")).toBe(1);
  });

  it("is translated into Ukrainian, including system categories", async () => {
    backend.wallets = [testWallet];

    renderApp("/transactions", "uk");

    expect(await screen.findByRole("heading", { name: "Транзакції" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Гаманці" })).toBeInTheDocument();
    expect(screen.getAllByRole("option", { name: "Продукти" })).not.toHaveLength(0);
  });
});

describe("categories", () => {
  it("adds, rejects a duplicate and deletes an own category", async () => {
    const user = renderApp("/categories");

    expect(await screen.findByText("Groceries")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Pets");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Pets")).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/categories")).toEqual({ name: "Pets", kind: "expense" });

    await user.type(screen.getByLabelText("Name"), "Pets");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("Pets")).not.toBeInTheDocument());
  });
});
