import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useState } from "react";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { HistoryProgress } from "./HistoryProgress.tsx";

// The Monobank screen with the mockup's data. The stories run the real app against an in-memory
// backend; the progress story renders the card with a made-up progress, which the backend does
// not report yet.

const account = (id: string, name: string, currency: string, balance: string) => ({
  wallet_id: id,
  wallet_name: name,
  currency,
  bank_balance: balance,
  credit_limit: "0.00",
  history_from: "2026-01-01T00:00:00.000Z",
  last_synced_at: new Date(Date.now() - 5 * 60_000).toISOString(),
  syncing: false,
  loading_history: false,
  archived: false,
  error_code: null,
});

const ACCOUNTS = [
  account("w-black", "Monobank чорна", "UAH", "48320.40"),
  account("w-white", "Monobank біла", "UAH", "12840.00"),
  account("w-usd", "Monobank USD", "USD", "1240.00"),
  account("w-jar", "Банка «Відпустка»", "UAH", "21500.00"),
];

type Mode = "connected" | "loading-history" | "disconnected" | "loading" | "error";

function makeApp(layout: ShellLayout, mode: Mode) {
  const backend = fakeBackend();

  backend.hasRefreshCookie = true;
  backend.monobankConnected = mode === "connected" || mode === "loading-history";

  backend.monobankAccounts =
    mode === "loading-history"
      ? ACCOUNTS.map((item, index) => ({ ...item, loading_history: index < 2 }))
      : ACCOUNTS;

  const fetch: typeof backend.fetch = (input, init) => {
    const status =
      input.endsWith("/api/v1/integrations/monobank") && (init?.method ?? "GET") === "GET";

    if (status && mode === "loading") return new Promise(() => undefined);

    if (status && mode === "error") {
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
      history: createMemoryHistory({ initialEntries: ["/monobank"] }),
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

function Both(props: { layout: ShellLayout; width: string; mode: Mode }) {
  return (
    <div className="flex flex-col gap-6 overflow-auto p-6">
      {(["dark", "light"] as const).map((theme) => (
        <Panel key={theme} {...props} theme={theme} />
      ))}
    </div>
  );
}

const meta = { title: "Screens/Monobank" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const ConnectedDesktop1440: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="connected" />,
};

export const DisconnectedDesktop1440: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="disconnected" />,
};

export const Tablet820: Story = {
  render: () => <Both layout="tablet" width="w-205" mode="connected" />,
};

export const TabletDisconnected820: Story = {
  render: () => <Both layout="tablet" width="w-205" mode="disconnected" />,
};

export const ConnectedMobile390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="connected" />,
};

export const ConnectMobile390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="disconnected" />,
};

export const LoadingHistoryDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="loading-history" />,
};

export const LoadingDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="loading" />,
};

export const ErrorDesktop: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="error" />,
};

const progress = { done: 9, total: 12, minutesTotal: 12, minutesLeft: 3 };

/** The card with the mockup's progress (9 of 12 months, 3 minutes left). */
export const HistoryProgressCard: Story = {
  render: () => (
    <div className="flex flex-wrap gap-6 p-6">
      {(["dark", "light"] as const).map((theme) => (
        <div
          key={theme}
          data-theme={theme}
          className="grid gap-4 bg-background p-6 text-foreground"
        >
          <div className="w-190">
            <HistoryProgress compact={false} accounts={[]} progress={progress} />
          </div>

          <div className="w-97.5">
            <HistoryProgress compact accounts={[]} progress={progress} />
          </div>
        </div>
      ))}
    </div>
  ),
};
