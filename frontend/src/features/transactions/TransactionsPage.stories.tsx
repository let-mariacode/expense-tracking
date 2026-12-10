import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import type { Category, Transaction, Wallet } from "@/api/schemas.ts";
import { App, createAppInstance } from "@/app/App.tsx";
import { ApiContext } from "@/app/api-context.ts";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog.tsx";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet.tsx";
import { createApiClient } from "@/api/client.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { TransactionDetail } from "./TransactionDetail.tsx";
import { SplitEditor } from "./SplitEditor.tsx";
import { TransactionFiltersSheet } from "./TransactionFiltersSheet.tsx";
import { TransactionForm } from "./TransactionForm.tsx";
import { defaultFilters } from "./filters.ts";

// The Transactions screen with mockup data. The full-screen stories run the real app
// against an in-memory backend; the overlay stories render one piece open in place.
// Overlays portal to <body>, so they follow the toolbar's Theme.

const WALLETS: Wallet[] = [
  {
    id: "w-black",
    name: "Monobank чорна",
    type: "bank_card",
    currency: "UAH",
    initial_balance: "0.00",
    balance: "48210.40",
    source: "monobank",
    archived: false,
  },
  {
    id: "w-cash",
    name: "Готівка",
    type: "cash",
    currency: "UAH",
    initial_balance: "0.00",
    balance: "3200.00",
    source: "manual",
    archived: false,
  },
] as Wallet[];

const CATEGORIES: Category[] = [
  { id: "cat-groceries", kind: "expense", is_system: true, slug: "groceries", name: null },
  { id: "cat-salary", kind: "income", is_system: true, slug: "salary", name: null },
] as Category[];

const row = (
  id: string,
  day: string,
  amount: string,
  description: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  wallet_id: "w-black",
  occurred_at: `2026-12-${day}T10:30:00.000Z`,
  source: "monobank",
  amount,
  currency: "UAH",
  settlement_amount: amount,
  settlement_currency: "UAH",
  description,
  merchant_name: description,
  merchant_key: description.toLowerCase(),
  category_id: amount.startsWith("-") ? "cat-groceries" : "cat-salary",
  category_source: "merchant_rule",
  transfer_transaction_id: null,
  merchant_flag: null,
  splits: [],
  ...over,
});

const ROWS = [
  row("t1", "08", "-842.50", "Сільпо"),
  row("t2", "08", "60971.00", "Зарплата", { source: "import", category_source: "manual" }),
  row("t3", "07", "-4280.00", "Rozetka", { category_source: "llm" }),
  row("t4", "07", "-15.49", "Netflix", {
    amount: "-15.49",
    currency: "USD",
    settlement_amount: "-640.00",
    category_id: null,
    category_source: null,
  }),
  row("t5", "06", "-1395.00", "Оренда", { source: "manual", wallet_id: "w-cash" }),
];

/** Phase 7: an online store, an unclear merchant and a divided purchase. */
const ROWS_REVIEW = [
  row("r1", "08", "-4280.00", "Rozetka", { merchant_flag: "online_store" }),
  row("r2", "08", "-250.00", "LiqPay*shop 4412", { merchant_flag: "unclear" }),
  row("r3", "07", "-1240.00", "Auchan", {
    splits: [
      { id: "p1", amount: "-900.00", category_id: "cat-groceries", note: "Їжа" },
      { id: "p2", amount: "-340.00", category_id: null, note: "Подарунок" },
    ],
  }),
  row("r4", "06", "-95.00", "Кава", { source: "manual" }),
];

function makeApp(layout: ShellLayout, transactions: unknown[]) {
  const backend = fakeBackend();

  backend.hasRefreshCookie = true;
  backend.wallets = WALLETS as never;
  backend.transactions = transactions as never;

  return {
    layout,
    instance: createAppInstance({
      api: { fetch: backend.fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({ initialEntries: ["/transactions"] }),
      language: "uk",
    }),
  };
}

function Panel(props: {
  layout: ShellLayout;
  width: string;
  theme: "dark" | "light";
  transactions: unknown[];
}) {
  const [app] = useState(() => makeApp(props.layout, props.transactions));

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

function Both(props: { layout: ShellLayout; width: string; transactions?: unknown[] }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      {(["dark", "light"] as const).map((theme) => (
        <Panel key={theme} {...props} theme={theme} transactions={props.transactions ?? ROWS} />
      ))}
    </div>
  );
}

const meta = { title: "Screens/Transactions" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };

export const EmptyDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" transactions={[]} />,
};

export const EmptyMobile: Story = {
  render: () => <Both layout="mobile" width="w-97.5" transactions={[]} />,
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
      <Dialog defaultOpen>
        <DialogContent
          className="max-w-140 gap-5"
          closeClassName="top-4 right-4 size-11 rounded-12"
        >
          <DialogTitle className="text-22 font-extrabold">Нова транзакція</DialogTitle>

          <TransactionForm wallets={WALLETS} categories={CATEGORIES} onDone={() => undefined} />
        </DialogContent>
      </Dialog>
    </Providers>
  ),
};

export const EditDialog: Story = {
  render: () => (
    <Providers>
      <Dialog defaultOpen>
        <DialogContent
          className="max-w-140 gap-5"
          closeClassName="top-4 right-4 size-11 rounded-12"
        >
          <DialogTitle className="text-22 font-extrabold">Змінити транзакцію</DialogTitle>

          <TransactionForm
            wallets={WALLETS}
            categories={CATEGORIES}
            transaction={ROWS[4] as unknown as Transaction}
            onDone={() => undefined}
          />
        </DialogContent>
      </Dialog>
    </Providers>
  ),
};

export const AddSheetMobile: Story = {
  render: () => (
    <Providers>
      <Sheet defaultOpen>
        <SheetContent>
          <SheetTitle>Нова транзакція</SheetTitle>

          <TransactionForm wallets={WALLETS} categories={CATEGORIES} onDone={() => undefined} />
        </SheetContent>
      </Sheet>
    </Providers>
  ),
};

export const DetailSheetMobile: Story = {
  render: () => (
    <Providers>
      <Sheet defaultOpen>
        <SheetContent>
          <SheetTitle className="sr-only">Деталі</SheetTitle>

          <TransactionDetail
            transaction={ROWS[0] as unknown as Transaction}
            wallets={WALLETS}
            categories={CATEGORIES}
            variant="sheet"
            onEdit={() => undefined}
            onDelete={() => undefined}
          />
        </SheetContent>
      </Sheet>
    </Providers>
  ),
};

export const FiltersSheetMobile: Story = {
  render: () => (
    <Providers>
      <TransactionFiltersSheet
        open
        onOpenChange={() => undefined}
        values={defaultFilters(new Date())}
        defaults={defaultFilters(new Date())}
        onApply={() => undefined}
        wallets={WALLETS}
        categories={CATEGORIES}
        count={ROWS.length}
      />
    </Providers>
  ),
};

export const ReviewDesktop1440: Story = {
  render: () => <Both layout="desktop" width="w-360" transactions={ROWS_REVIEW} />,
};

export const ReviewMobile390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" transactions={ROWS_REVIEW} />,
};

export const SplitDialogOpen: Story = {
  render: () => (
    <Providers>
      <Dialog defaultOpen>
        <DialogContent
          className="max-w-140 gap-5"
          closeClassName="top-4 right-4 size-11 rounded-12"
        >
          <DialogTitle className="text-22 font-extrabold">Розбити покупку</DialogTitle>

          <SplitEditor
            transaction={ROWS_REVIEW[0] as unknown as Transaction}
            categories={CATEGORIES}
            onDone={() => undefined}
          />
        </DialogContent>
      </Dialog>
    </Providers>
  ),
};

export const SplitEditSheetMobile: Story = {
  render: () => (
    <Providers>
      <Sheet defaultOpen>
        <SheetContent>
          <SheetTitle>Розбити покупку</SheetTitle>

          <SplitEditor
            transaction={ROWS_REVIEW[2] as unknown as Transaction}
            categories={CATEGORIES}
            onDone={() => undefined}
          />
        </SheetContent>
      </Sheet>
    </Providers>
  ),
};
