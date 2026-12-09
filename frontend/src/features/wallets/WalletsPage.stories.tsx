import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { Wallet } from "@/api/schemas.ts";
import { App, createAppInstance } from "@/app/App.tsx";
import { ApiContext } from "@/app/api-context.ts";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { createApiClient } from "@/api/client.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { WalletDialog } from "./WalletDialog.tsx";

// The Wallets screen with the mockup's data. The full-screen stories run the real app against an
// in-memory backend; the overlay stories render the add dialog and sheet open in place.

const wallet = (id: string, name: string, over: Partial<Wallet>): Wallet => ({
  id,
  name,
  type: "bank_card",
  currency: "UAH",
  initial_balance: "0.00",
  balance: "0.00",
  source: "manual",
  archived: false,
  ...over,
});

const WALLETS: Wallet[] = [
  wallet("w-black", "Monobank чорна", { balance: "48320.40", source: "monobank" }),
  wallet("w-cash", "Готівка", { type: "cash", balance: "6200.00" }),
  wallet("w-usd", "Валютна картка", { currency: "USD", balance: "1240.00" }),
  wallet("w-eur", "Депозит", { currency: "EUR", type: "ewallet", balance: "860.00" }),
];

/** Fixed conversions to the hryvnia, as decimal strings. */
const IN_HRYVNIA: Record<string, string> = { "w-usd": "51000.00", "w-eur": "39160.00" };

const tx = (id: string, walletId: string, day: string, amount: string, name: string) => ({
  id,
  wallet_id: walletId,
  occurred_at: `2026-12-${day}T10:30:00.000Z`,
  source: walletId === "w-black" ? "monobank" : "manual",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description: name,
  merchant_name: name,
  merchant_key: name.toLowerCase(),
  category_id: amount.startsWith("-") ? "cat-groceries" : "cat-salary",
  category_source: "merchant_rule",
  transfer_transaction_id: null,
});

const ROWS = [
  tx("t1", "w-black", "08", "-842.50", "Сільпо"),
  tx("t2", "w-black", "08", "60971.00", "Зарплата"),
  tx("t3", "w-black", "07", "-4280.00", "Rozetka"),
  tx("t4", "w-cash", "06", "-1395.00", "Оренда"),
];

type Mode = "normal" | "empty" | "loading" | "error";

function makeApp(layout: ShellLayout, mode: Mode) {
  const backend = fakeBackend();

  backend.hasRefreshCookie = true;
  backend.wallets = (mode === "empty" ? [] : WALLETS) as never;
  backend.transactions = ROWS as never;

  backend.convertWallet = (row, currency) => ({
    status: "ok",
    amount: IN_HRYVNIA[row.id] ?? String(row.balance),
    currency,
    rate: "1",
    providers: ["monobank"],
    as_of: "2026-12-09T10:00:00.000Z",
    stale: false,
  });

  const fetch: typeof backend.fetch = (input, init) => {
    const url = input;

    if (/\/api\/v1\/wallets\b/.test(url) && mode === "loading") return new Promise(() => undefined);

    if (/\/api\/v1\/wallets\b/.test(url) && mode === "error") {
      return Promise.resolve(
        new Response(JSON.stringify({ error: { code: "internal_error", message: "Failed" } }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
      );
    }

    return backend.fetch(input, init);
  };

  return {
    layout,
    instance: createAppInstance({
      api: { fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({ initialEntries: ["/wallets"] }),
      language: "uk",
    }),
  };
}

function Panel(props: { layout: ShellLayout; width: string; theme: "dark" | "light"; mode: Mode }) {
  const [app] = useState(() => makeApp(props.layout, props.mode));

  // transform-gpu makes this the containing block of fixed elements (the bottom bar).
  return (
    <div
      data-theme={props.theme}
      className={`${props.width} h-250 shrink-0 transform-gpu overflow-auto rounded-12 border border-border bg-background text-foreground`}
    >
      <LayoutOverride value={app.layout}>
        <App instance={app.instance} />
      </LayoutOverride>
    </div>
  );
}

function Both(props: { layout: ShellLayout; width: string; mode?: Mode }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      {(["dark", "light"] as const).map((theme) => (
        <Panel key={theme} {...props} theme={theme} mode={props.mode ?? "normal"} />
      ))}
    </div>
  );
}

const meta = { title: "Screens/Wallets" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };

export const EmptyDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="empty" />,
};

export const EmptyMobile: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="empty" />,
};

export const LoadingDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="loading" />,
};

export const LoadingMobile: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="loading" />,
};

export const ErrorDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="error" />,
};

function Providers({ children }: { children: ReactNode }) {
  const [state] = useState(() => {
    const backend = fakeBackend();

    backend.hasRefreshCookie = true;

    return {
      api: createApiClient({ fetch: backend.fetch, locks: null }),
      client: new QueryClient(),
    };
  });

  return (
    <ApiContext value={state.api}>
      <QueryClientProvider client={state.client}>{children}</QueryClientProvider>
    </ApiContext>
  );
}

export const AddDialog: Story = {
  render: () => (
    <Providers>
      <WalletDialog open onOpenChange={() => undefined} asSheet={false} />
    </Providers>
  ),
};

export const AddSheetMobile: Story = {
  render: () => (
    <Providers>
      <WalletDialog open onOpenChange={() => undefined} asSheet />
    </Providers>
  ),
};
