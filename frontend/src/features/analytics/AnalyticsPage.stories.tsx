import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useState } from "react";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { todayIn } from "@/lib/dates.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { monthKeys } from "./view.ts";

// The Analytics screen with the mockup's data. The stories run the real app against an in-memory
// backend whose answers depend on the asked month, so the comparison with the month before works.

const ZONE = "Europe/Kyiv";

/** Income and expenses of the last six months, in thousands (Jul to Dec of the mockup). */
const MONTHS: [string, string][] = [
  ["58000", "41000"],
  ["58000", "36000"],
  ["61000", "44000"],
  ["61000", "39000"],
  ["62000", "42000"],
  ["64320", "38420"],
];

const net = (income: string, expenses: string) => String(Number(income) - Number(expenses));

const NAMES: Record<string, string> = {
  "cat-groceries": "Продукти",
  "cat-housing": "Житло та комуналка",
  "cat-transport": "Транспорт",
  "cat-subscriptions": "Підписки",
  "cat-other-a": "Розваги",
  "cat-other-b": "Одяг",
};

const CATEGORIES = [
  { id: "cat-groceries", total: "14530.00" },
  { id: "cat-housing", total: "11200.00" },
  { id: "cat-transport", total: "5340.00" },
  { id: "cat-subscriptions", total: "3120.00" },
  { id: "cat-other-a", total: "2100.00" },
  { id: "cat-other-b", total: "2130.00" },
];

/** The month before: groceries 6% lower, transport 12% higher, subscriptions the same. */
const PREVIOUS = [
  { id: "cat-groceries", total: "13708.00" },
  { id: "cat-housing", total: "11200.00" },
  { id: "cat-transport", total: "6068.00" },
  { id: "cat-subscriptions", total: "3120.00" },
];

const categoryTotals = (list: { id: string; total: string }[], whole: string) =>
  list.map((entry) => ({
    category_id: entry.id,
    total: entry.total,
    percentage: String((Number(entry.total) / Number(whole)) * 100),
    count: 3,
  }));

const base = {
  timezone: ZONE,
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
};

const tx = (id: string, amount: string, name: string, day: string) => ({
  id,
  wallet_id: "w-black",
  occurred_at: `${day}T10:30:00.000Z`,
  source: "monobank",
  amount: `-${amount}`,
  currency: "UAH",
  settlement_amount: `-${amount}`,
  settlement_currency: "UAH",
  description: name,
  merchant_name: name,
  merchant_key: name.toLowerCase(),
  category_id: null,
  category_source: "merchant_rule",
  transfer_transaction_id: null,
});

type Mode = "normal" | "empty" | "loading" | "error";

function makeApp(layout: ShellLayout, mode: Mode) {
  const backend = fakeBackend();
  const today = todayIn(ZONE);
  const keys = monthKeys(today, 6);
  const month = today.slice(0, 7);

  backend.hasRefreshCookie = true;

  backend.wallets = [
    {
      id: "w-black",
      name: "Monobank чорна",
      type: "bank_card",
      currency: "UAH",
      initial_balance: "0.00",
      balance: "144680.40",
      source: "monobank",
      archived: false,
    },
  ] as never;

  backend.transactions = [
    tx("t1", "4280.00", "Комуналка", `${month}-07`),
    tx("t2", "2140.00", "Сільпо", `${month}-06`),
    tx("t3", "1126.00", "АТБ", `${month}-05`),
    tx("t4", "980.00", "Uber", `${month}-04`),
    tx("t5", "643.00", "Netflix", `${month}-03`),
  ] as never;

  const trends = {
    ...base,
    from: `${keys[0]}-01`,
    to: today,
    interval: "month",
    series: keys.map((key, index) => {
      const [income, expenses] = MONTHS[index] ?? ["0", "0"];

      return { period: key, income, expenses, net: net(income, expenses) };
    }),
  };

  const summary = (current: boolean) => {
    const start = current ? `${month}-01` : `${keys[4]}-01`;
    const [income, expenses] = current ? (MONTHS[5] ?? ["0", "0"]) : (MONTHS[4] ?? ["0", "0"]);

    return {
      ...base,
      from: start,
      to: current ? today : `${keys[4]}-28`,
      total_income: income,
      total_expenses: expenses,
      net: net(income, expenses),
      expense_count: 40,
      income_count: 2,
      expense_categories: categoryTotals(current ? CATEGORIES : PREVIOUS, expenses),
      income_categories: [],
    };
  };

  const fetch: typeof backend.fetch = (input, init) => {
    const empty = mode === "empty";

    if (input.includes("/api/v1/categories") && (init?.method ?? "GET") === "GET") {
      const categories = Object.entries(NAMES).map(([id, name]) => ({
        id,
        kind: "expense",
        is_system: false,
        slug: null,
        name,
      }));

      return Promise.resolve(
        new Response(JSON.stringify({ categories }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }

    if (/\/api\/v1\/analytics\//.test(input)) {
      if (mode === "loading") return new Promise(() => undefined);

      if (mode === "error") {
        return Promise.resolve(
          new Response(JSON.stringify({ error: { code: "internal_error", message: "Failed" } }), {
            status: 500,
            headers: { "content-type": "application/json" },
          }),
        );
      }

      const current = input.includes(`from=${month}-01`);

      backend.analyticsTrends = empty ? { ...trends, series: [] } : trends;
      backend.analyticsSummary = summary(current);
    }

    return backend.fetch(input, init);
  };

  return {
    layout,
    instance: createAppInstance({
      api: { fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({ initialEntries: ["/analytics"] }),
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

const meta = { title: "Screens/Analytics" } satisfies Meta;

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
