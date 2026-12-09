import type { Meta, StoryObj } from "@storybook/react-vite";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { Wallet } from "@/api/schemas.ts";
import { App, createAppInstance } from "@/app/App.tsx";
import { LayoutOverride, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { fakeBackend } from "@/test/fake-backend.ts";
import { importPolling } from "./queries.ts";

// The Import screen with the mockup's data. The stories run the real app against an in-memory
// backend. The result stories choose a file and submit it from an effect, as a person would.

const WALLETS = [
  {
    id: "w-black",
    name: "Monobank чорна",
    type: "bank_card",
    currency: "UAH",
    initial_balance: "0.00",
    balance: "48320.40",
    source: "manual",
    archived: false,
  },
] satisfies Wallet[];

const recent = (id: string, name: string, day: string, counts: [number, number, number]) => ({
  id,
  wallet_id: "w-black",
  bank_format: name.startsWith("revolut") ? "revolut" : "privatbank",
  file_kind: name.endsWith(".csv") ? "csv" : "xlsx",
  original_filename: name,
  file_size: 86016,
  status: "completed",
  error: null,
  total_rows: counts[0] + counts[1] + counts[2],
  imported_count: counts[0],
  duplicates_skipped: counts[1],
  skipped_count: 0,
  error_count: counts[2],
  created_at: day,
  started_at: day,
  finished_at: day,
  errors: [],
  errors_truncated: false,
});

const RECENT = [
  recent("i1", "privat_2026-11.xlsx", "2026-12-08T10:00:00.000Z", [118, 21, 2]),
  recent("i2", "privat_2026-10.xlsx", "2026-11-03T10:00:00.000Z", [131, 0, 0]),
  recent("i3", "revolut_usd.csv", "2026-10-28T10:00:00.000Z", [54, 6, 0]),
];

type Mode = "form" | "result" | "generic";

function makeApp(layout: ShellLayout, mode: Mode) {
  importPolling.intervalMs = 200;

  const backend = fakeBackend();

  backend.hasRefreshCookie = true;
  backend.wallets = WALLETS as never;
  backend.imports = RECENT as never;

  backend.importOutcome = {
    status: "completed",
    total_rows: 141,
    imported_count: 118,
    duplicates_skipped: 21,
    skipped_count: 1,
    error_count: 2,
    errors: [
      { row_number: 12, code: "currency_mismatch", message: "x" },
      { row_number: 57, code: "invalid_amount", message: "x" },
    ],
    errors_truncated: false,
  };

  return {
    layout,
    mode,
    instance: createAppInstance({
      api: { fetch: backend.fetch, locks: null },
      queryClient: new QueryClient({ defaultOptions: { queries: { retry: false } } }),
      history: createMemoryHistory({ initialEntries: ["/imports"] }),
      language: "uk",
    }),
  };
}

/** Picks a file in the page's input and presses the submit button. */
function useAutoUpload(root: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    const timer = setInterval(() => {
      const input = root.current?.querySelector<HTMLInputElement>("#import-file");
      const submit = root.current?.querySelector<HTMLButtonElement>("button[type=submit]");

      if (!input || !submit) return;

      clearInterval(timer);

      const data = new DataTransfer();

      data.items.add(new File(["x".repeat(86016)], "privat_2026-11.xlsx"));
      input.files = data.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));

      setTimeout(() => submit.click(), 100);
    }, 100);

    return () => clearInterval(timer);
  }, [root, enabled]);
}

/** Picks a file without sending it: the filled form. */
function useFilledFile(root: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    const timer = setInterval(() => {
      const input = root.current?.querySelector<HTMLInputElement>("#import-file");

      if (!input) return;

      clearInterval(timer);

      const data = new DataTransfer();

      data.items.add(new File(["x".repeat(86016)], "privat_2026-11.xlsx"));
      input.files = data.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, 100);

    return () => clearInterval(timer);
  }, [root, enabled]);
}

function Panel(props: { layout: ShellLayout; width: string; theme: "dark" | "light"; mode: Mode }) {
  const [app] = useState(() => makeApp(props.layout, props.mode));
  const root = useRef<HTMLDivElement>(null);

  useAutoUpload(root, props.mode === "result");
  useFilledFile(root, props.mode !== "result");

  // Chooses "Other bank" for the mapping story.
  useEffect(() => {
    if (props.mode !== "generic") return;

    const timer = setInterval(() => {
      const chip = [
        ...(root.current?.querySelectorAll<HTMLButtonElement>("[role=radio]") ?? []),
      ].find((button) => button.textContent === "Інший банк");

      if (!chip) return;

      clearInterval(timer);
      chip.click();
    }, 100);

    return () => clearInterval(timer);
  }, [props.mode]);

  return (
    <div
      ref={root}
      data-theme={props.theme}
      className={`${props.width} h-225 shrink-0 transform-gpu overflow-auto rounded-12 border border-border bg-background text-foreground`}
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
        <Panel key={theme} {...props} theme={theme} mode={props.mode ?? "form"} />
      ))}
    </div>
  );
}

const meta = { title: "Screens/Import" } satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

export const Desktop1440: Story = { render: () => <Both layout="desktop" width="w-360" /> };

export const Tablet820: Story = { render: () => <Both layout="tablet" width="w-205" /> };

export const Mobile390: Story = { render: () => <Both layout="mobile" width="w-97.5" /> };

export const DesktopResult: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="result" />,
};

export const MobileResult390: Story = {
  render: () => <Both layout="mobile" width="w-97.5" mode="result" />,
};

export const GenericMapping: Story = {
  render: () => <Both layout="desktop" width="w-360" mode="generic" />,
};
