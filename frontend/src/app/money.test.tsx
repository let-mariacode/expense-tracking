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

    expect(await screen.findByText("Create your first wallet")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Name"), "Cash");
    await user.click(
      within(screen.getByRole("group", { name: "Type" })).getByRole("button", { name: "Cash" }),
    );
    await user.clear(screen.getByLabelText("Initial balance"));
    await user.type(screen.getByLabelText("Initial balance"), "1 500,50");
    await user.click(screen.getByRole("button", { name: "Create" }));

    expect(
      await screen.findByRole("heading", { name: "Cash: recent operations" }),
    ).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/wallets")).toEqual({
      name: "Cash",
      type: "cash",
      currency: "UAH",
      initial_balance: "1500.50",
    });
  });
});

/** Opens the add dialog from the page header (the empty state repeats the button). */
async function openAdd(user: ReturnType<typeof userEvent.setup>) {
  await user.click((await screen.findAllByRole("button", { name: "Add" }))[0] as HTMLElement);

  return within(await screen.findByRole("dialog"));
}

const list = async () => within(await screen.findByRole("region", { name: "Transaction list" }));

describe("transactions", () => {
  it("asks for a wallet first", async () => {
    const user = renderApp("/transactions");
    const dialog = await openAdd(user);

    expect(await dialog.findByRole("link", { name: "Go to wallets" })).toBeInTheDocument();
  });

  it("sends an expense as a negative decimal string", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");
    const dialog = await openAdd(user);

    await user.type(await dialog.findByLabelText("Amount"), "250,5");
    await user.click(dialog.getByRole("button", { name: "Groceries" }));
    await user.type(dialog.getByLabelText("Description"), "Silpo");
    await user.click(dialog.getByRole("button", { name: "Add expense" }));

    expect(await (await list()).findByText("Silpo")).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/transactions/quick")).toEqual({
      wallet_id: testWallet.id,
      amount: "-250.5",
      currency: "UAH",
      description: "Silpo",
      category_id: "cat-groceries",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("asks what the wallet was charged for another currency", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions");
    const dialog = await openAdd(user);
    const currency = await dialog.findByLabelText("Currency");

    await waitFor(() => expect(currency).toBeEnabled());
    await user.selectOptions(currency, "USD");
    await user.type(dialog.getByLabelText("Amount"), "10");
    await user.click(dialog.getByRole("button", { name: "Add expense" }));

    expect(dialog.getByRole("alert")).toHaveTextContent("Enter the amount charged to the wallet");

    await user.type(dialog.getByLabelText("Charged to wallet (UAH)"), "415.25");
    await user.click(dialog.getByRole("button", { name: "Add expense" }));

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
    const dialog = await openAdd(user);

    await user.type(await dialog.findByLabelText("Amount"), "0");
    await user.click(dialog.getByRole("button", { name: "Add expense" }));

    expect(dialog.getByRole("alert")).toHaveTextContent("greater than zero");
    expect(backend.count("POST", "/api/v1/transactions/quick")).toBe(0);
  });

  it("loads more, changes a category and deletes after a confirmation", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [existing("t1", "-10.00", "First"), existing("t2", "-20.00", "Second")];
    backend.pageSize = 1;

    const user = renderApp("/transactions");

    expect(await (await list()).findByText("First")).toBeInTheDocument();
    expect((await list()).queryByText("Second")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Load more" }));

    expect(await (await list()).findByText("Second")).toBeInTheDocument();

    // The first row is preselected: change its category in the edit dialog.
    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const dialog = within(await screen.findByRole("dialog"));

    await user.click(await dialog.findByRole("button", { name: "Groceries" }));
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sentBody("PATCH", "/api/v1/transactions/t1")).toMatchObject({
        category_id: "cat-groceries",
      }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    // Deleting asks first, and only the confirmation deletes.
    await user.click(screen.getByRole("button", { name: "Delete" }));

    const confirm = within(await screen.findByRole("alertdialog"));

    expect(backend.count("DELETE", "/api/v1/transactions/t1")).toBe(0);

    await user.click(confirm.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("First")).not.toBeInTheDocument());
  });

  it("edits without resending an unchanged date or category", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [existing("t1", "-10.00", "Tea")];

    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const form = within(await screen.findByRole("dialog"));

    expect(form.getByRole("heading", { name: "Edit transaction" })).toBeInTheDocument();

    await user.clear(form.getByLabelText("Amount"));
    await user.type(form.getByLabelText("Amount"), "12");
    await user.click(form.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(sentBody("PATCH", "/api/v1/transactions/t1")).toEqual({
        wallet_id: testWallet.id,
        amount: "-12",
        currency: "UAH",
        description: "Tea",
      }),
    );
  });

  it("sends only the category when an imported transaction is edited", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [{ ...existing("t1", "-2108.00", "Одяг та взуття"), source: "import" }];

    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const form = within(await screen.findByRole("dialog"));

    await user.click(await form.findByRole("button", { name: "Groceries" }));
    await user.click(form.getByRole("button", { name: "Save" }));

    // Any other field, even unchanged, is refused by the API for a bank or imported row.
    await waitFor(() =>
      expect(sentBody("PATCH", "/api/v1/transactions/t1")).toEqual({
        category_id: "cat-groceries",
      }),
    );
  });

  it("filters through the API", async () => {
    backend.wallets = [testWallet];
    backend.transactions = [existing("t1", "-10.00", "Tea")];

    const user = renderApp("/transactions");

    await user.click(await screen.findByRole("radio", { name: "Income" }));

    expect(await screen.findByText("Nothing found")).toBeInTheDocument();
    // Along with the default period (the current month) the type goes to the API.
    expect(
      backend.transactionQueries.filter(
        (params) => params.get("type") === "income" && params.has("from") && params.has("to"),
      ),
    ).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Reset filters" }));

    expect(await (await list()).findByText("Tea")).toBeInTheDocument();
  });

  it("is translated into Ukrainian, including system categories", async () => {
    backend.wallets = [testWallet];

    const user = renderApp("/transactions", "uk");

    expect(await screen.findByRole("heading", { name: "Транзакції" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Гаманці" })).toBeInTheDocument();

    await user.click((await screen.findAllByRole("button", { name: "Додати" }))[0] as HTMLElement);

    expect(await screen.findByRole("button", { name: "Продукти" })).toBeInTheDocument();
  });
});

describe("categories", () => {
  it("adds, rejects a duplicate and deletes an own category", async () => {
    const user = renderApp("/categories");

    await user.click(await screen.findByRole("button", { name: "+ New category" }));
    await user.type(await screen.findByLabelText("Name"), "Pets");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("heading", { name: "Pets" })).toBeInTheDocument();
    expect(sentBody("POST", "/api/v1/categories")).toEqual({ name: "Pets", kind: "expense" });

    await user.click(screen.getByRole("button", { name: "+ New category" }));
    await user.type(await screen.findByLabelText("Name"), "Pets");
    await user.click(screen.getByRole("button", { name: "Add" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");

    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Delete category" }));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByRole("heading", { name: "Pets" })).toBeNull());
  });
});
