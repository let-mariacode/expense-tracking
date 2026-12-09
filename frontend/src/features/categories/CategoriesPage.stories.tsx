import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { fakeBackend } from "@/test/fake-backend.ts";

// The Categories screen with the mockup's data. The stories run the real app against an
// in-memory backend. The mobile detail story taps the first row from an effect.

const system = (slug: string) => ({
  id: `cat-${slug}`,
  kind: "expense",
  is_system: true,
  slug,
  name: null,
});

const CATEGORIES = [
  system("groceries"),
  system("restaurants"),
  system("transport"),
  system("housing"),
  system("subscriptions"),
  system("health"),
  system("entertainment"),
  { id: "cat-dog", kind: "expense", is_system: false, slug: null, name: "Собака" },
];

const total = (slug: string, amount: string, count: number, percentage: string) => ({
  category_id: `cat-${slug}`,
  total: amount,
  percentage,
  count,
});

const SUMMARY = {
  from: "2026-12-01",
  to: "2026-12-09",
  timezone: "Europe/Kyiv",
  display_currency: "UAH",
  exclude_transfers: true,
  unconverted: { count: 0, by_currency: [] },
  total_expenses: "64320.00",
  total_income: "60971.00",
  net: "-3349.00",
  expense_count: 198,
  income_count: 1,
  expense_categories: [
    total("groceries", "24420.50", 86, "38"),
    total("housing", "18400.00", 3, "29"),
    total("restaurants", "7290.00", 24, "11"),
    total("transport", "4880.00", 31, "8"),
    total("subscriptions", "2460.00", 12, "4"),
    total("health", "2150.00", 5, "3"),
    total("entertainment", "3100.00", 9, "5"),
    total("dog", "1619.50", 8, "2"),
  ],
  income_categories: [],
};

const rule = (id: string, key: string, slug: string) => ({
  id,
  merchant_key: key,
  kind: "expense",
  category_id: `cat-${slug}`,
});

const RULES = [
  rule("r1", "Сільпо", "groceries"),
  rule("r2", "АТБ", "groceries"),
  rule("r3", "Novus", "groceries"),
  rule("r4", "Аврора", "groceries"),
  rule("r5", "Uklon", "transport"),
  rule("r6", "Netflix", "subscriptions"),
  rule("r7", "Zoo.ua", "dog"),
];

type Mode = "normal" | "empty" | "loading" | "error" | "detail";

function makeApp(layout: ShellLayout, mode: Mode) {
  const backend = fakeBackend();

  backend.hasRefreshCookie = true;
  backend.analyticsSummary = SUMMARY;
  backend.merchantRules = RULES;

  const fetch: typeof backend.fetch = (input, init) => {
    const list = input.endsWith("/api/v1/categories") && (init?.method ?? "GET") === "GET";

    if (list && mode === "loading") return new Promise(() => undefined);

    if (list && mode === "error") {
      return Promise.resolve(
        new Response(JSON.stringify({ error: { code: "internal_error", message: "Failed" } }), {
          status: 500,
          headers: { "content-type": "application/json" },
        }),
      );
    }

    if (list) {
      return Promise.resolve(
        new Response(JSON.stringify({ categories: mode === "empty" ? [] : CATEGORIES }), {
          status: 200,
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
      history: createMemoryHistory({ initialEntries: ["/categories"] }),
      language: "uk",
    }),
  };
}

function Panel(props: { layout: ShellLayout; width: string; theme: "dark" | "light"; mode: Mode }) {
  const [app] = useState(() => makeApp(props.layout, props.mode));
  const root = useRef<HTMLDivElement>(null);

  // Taps the first category, as a person on a phone would.
  useEffect(() => {
    if (props.mode !== "detail") return;

    const timer = setInterval(() => {
      const row = root.current?.querySelector<HTMLButtonElement>("ul[aria-label] button");

      if (!row) return;

      clearInterval(timer);
      row.click();
    }, 100);

    return () => clearInterval(timer);
  }, [props.mode]);

  // transform-gpu makes this the containing block of fixed elements (the bottom bar).
  return (
    <div
      ref={root}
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

const meta = { title: "Screens/Categories" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };

export const MobileDetail390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="detail" />,
};

export const EmptyDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="empty" />,
};

export const LoadingDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="loading" />,
};

export const ErrorDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="error" />,
};
