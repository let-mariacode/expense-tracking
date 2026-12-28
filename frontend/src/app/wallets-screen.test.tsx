import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeBackend, testWallet } from "../test/fake-backend.ts";

import { App, createAppInstance } from "./App.tsx";

let backend: ReturnType<typeof fakeBackend>;

const wallets = [
  { ...testWallet, id: "w-mono", name: "Monobank black", balance: "48320.40", source: "monobank" },
  { ...testWallet, id: "w-cash", name: "Cash", type: "cash", balance: "6200.00" },
  { ...testWallet, id: "w-usd", name: "Foreign card", currency: "USD", balance: "1240.00" },
  {
    ...testWallet,
    id: "w-eur",
    name: "Deposit",
    currency: "EUR",
    type: "ewallet",
    balance: "860.00",
  },
];

const inHryvnia: Record<string, string> = { "w-usd": "49600.00", "w-eur": "38700.00" };

const row = (id: string, walletId: string, description: string) => ({
  id,
  wallet_id: walletId,
  occurred_at: "2026-12-08T10:00:00.000Z",
  source: "manual",
  amount: "-10.00",
  currency: "UAH",
  settlement_amount: "-10.00",
  settlement_currency: "UAH",
  description,
  merchant_name: null,
  merchant_key: null,
  category_id: null,
  category_source: null,
  transfer_transaction_id: null,
});

const monobankAccount = {
  wallet_name: "Monobank black",
  currency: "UAH",
  bank_balance: "48320.40",
  credit_limit: "0.00",
  history_from: "2026-09-01T09:00:00.000Z",
  syncing: false,
  loading_history: false,
  history_progress: null,
  archived: false,
  error_code: null,
};

function setWidth(layout: "mobile" | "tablet" | "desktop") {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width") ? layout === "mobile" : layout === "desktop",
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

beforeEach(() => {
  localStorage.clear();
  backend = fakeBackend();
  backend.hasRefreshCookie = true;
  backend.wallets = wallets;

  backend.convertWallet = (wallet, currency) => ({
    status: "ok",
    amount: inHryvnia[wallet.id] ?? wallet.balance,
    currency,
    rate: "1",
    providers: ["monobank"],
    as_of: "2026-12-09T10:00:00.000Z",
    stale: false,
  });

  backend.transactions = [
    row("t1", "w-cash", "Coffee"),
    row("t2", "w-cash", "Bakery"),
    row("t3", "w-cash", "Taxi"),
    row("t4", "w-cash", "Oldest one"),
    row("t5", "w-usd", "Netflix"),
  ];
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderApp() {
  const instance = createAppInstance({
    api: { fetch: backend.fetch, locks: null },
    queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
    history: createMemoryHistory({ initialEntries: ["/wallets"] }),
    language: "en",
  });

  render(<App instance={instance} />);

  return userEvent.setup();
}

describe("wallets screen", () => {
  it("shows the count, a total per currency and a card per wallet", async () => {
    renderApp();

    expect(await screen.findByText(/4 wallets in 3 currencies · total/)).toBeInTheDocument();

    expect(screen.getByText("In dollars")).toBeInTheDocument();
    expect(screen.getByText("$1,240.00", { selector: "div > span" })).toBeInTheDocument();
    expect(screen.getByText("€860.00", { selector: "div > span" })).toBeInTheDocument();

    for (const wallet of wallets) {
      expect(
        screen.getAllByRole("button", { name: new RegExp(wallet.name) }).length,
      ).toBeGreaterThan(0);
    }
  });

  it("selects a wallet and lists its last three operations", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: /Cash.*6,200/ }));

    const section = within(await screen.findByRole("region", { name: "Cash: recent operations" }));

    expect(await section.findByText("Coffee")).toBeInTheDocument();
    expect(section.getAllByRole("listitem")).toHaveLength(3);
    expect(section.queryByText("Netflix")).not.toBeInTheDocument();
    expect(section.getByText("Edited by hand")).toBeInTheDocument();
  });

  it("says how long ago each Monobank wallet was synchronized", async () => {
    backend.monobankConnected = true;

    backend.monobankAccounts = [
      {
        ...monobankAccount,
        wallet_id: "w-mono",
        last_synced_at: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
    ];

    renderApp();

    expect(await screen.findByText("Synced 5m ago")).toBeInTheDocument();
  });

  it("creates a manual wallet in a dialog and selects it", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "+ New wallet" }));

    const panel = within(await screen.findByRole("dialog"));

    await user.type(panel.getByLabelText("Name"), "Savings");

    await user.click(panel.getByRole("button", { name: "Create wallet" }));

    expect(
      await screen.findByRole("region", { name: "Savings: recent operations" }),
    ).toBeInTheDocument();

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const body = backend.requests.find((r) => r.method === "POST" && r.path === "/api/v1/wallets");

    expect(JSON.parse(String(body?.body))).toEqual({
      name: "Savings",
      type: "bank_card",
      currency: "UAH",
      initial_balance: "0",
    });
  });

  it("sends the Monobank choice to the connection page instead of making a wallet", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "+ New wallet" }));

    const panel = within(await screen.findByRole("dialog"));

    await user.click(await panel.findByRole("radio", { name: "Monobank" }));

    expect(panel.getByText(/The account will be linked to Monobank/)).toBeInTheDocument();
    expect(panel.queryByLabelText("Name")).not.toBeInTheDocument();

    await user.click(panel.getByRole("link", { name: "Connect Monobank" }));

    expect(await screen.findByRole("heading", { name: "Monobank" })).toBeInTheDocument();
    expect(backend.count("POST", "/api/v1/wallets")).toBe(0);
  });

  it("offers no Monobank when the server is not set up for it", async () => {
    backend.monobankAvailable = false;

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "+ New wallet" }));

    const panel = within(await screen.findByRole("dialog"));

    expect(panel.getByRole("radio", { name: "Manual" })).toBeInTheDocument();
    expect(panel.queryByRole("radio", { name: "Monobank" })).not.toBeInTheDocument();
  });

  it("validates the name before sending", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "+ New wallet" }));

    const panel = within(await screen.findByRole("dialog"));

    await user.click(panel.getByRole("button", { name: "Create wallet" }));

    expect(await panel.findByRole("alert")).toBeInTheDocument();

    expect(backend.requests.some((r) => r.method === "POST" && r.path === "/api/v1/wallets")).toBe(
      false,
    );
  });

  it("edits and archives a wallet through the Edit button", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: /Cash.*6,200/ }));
    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const dialog = within(await screen.findByRole("dialog"));

    await user.clear(dialog.getByLabelText("Name"));
    await user.type(dialog.getByLabelText("Name"), "Wallet cash");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("button", { name: /Wallet cash/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Edit" }));

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Archive" }),
    );

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: /Wallet cash/ })).not.toBeInTheDocument(),
    );

    await user.click(screen.getByLabelText("Show archived wallets"));

    expect(await screen.findByRole("button", { name: /Wallet cash/ })).toBeInTheDocument();
  });

  it("sends only the edited fields, so a balance moved by a sync stays", async () => {
    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    const dialog = within(await screen.findByRole("dialog"));

    backend.wallets = backend.wallets.map((w) => ({ ...w, initial_balance: "-250.00" }));

    await user.clear(dialog.getByLabelText("Name"));
    await user.type(dialog.getByLabelText("Name"), "Everyday card");
    await user.click(dialog.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const body = backend.requests.find((r) => r.method === "PATCH");

    expect(JSON.parse(String(body?.body))).toEqual({ name: "Everyday card" });
  });

  it("shows the empty state with a link to Monobank", async () => {
    backend.wallets = [];
    renderApp();

    expect(await screen.findByText("Create your first wallet")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Connect Monobank" })).toHaveAttribute(
      "href",
      "/monobank",
    );
  });

  it("uses a sheet and a row list on mobile", async () => {
    setWidth("mobile");

    const user = renderApp();

    expect(await screen.findByText(/Total · 4 wallets/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "New wallet" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New wallet" }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create wallet" })).toBeInTheDocument();
  });

  it("opens the add dialog from the tile on a tablet", async () => {
    setWidth("tablet");

    const user = renderApp();

    await user.click(await screen.findByRole("button", { name: "Add wallet" }));

    expect(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Create wallet" }),
    ).toBeInTheDocument();

    expect(screen.queryByRole("region", { name: "New wallet" })).not.toBeInTheDocument();
  });
});
