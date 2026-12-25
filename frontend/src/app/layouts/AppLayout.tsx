import type { ReactNode } from "react";

import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { AccountRestored } from "@/features/auth/AccountRestored.tsx";
import { AiConsentDialog } from "@/features/auth/AiConsentDialog.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { VerifyEmailBanner } from "@/features/auth/VerifyEmailBanner.tsx";
import { DisplayCurrencyProvider } from "@/features/currencies/display-currency.tsx";
import { monobankQueryOptions } from "@/features/monobank/queries.ts";
import { SyncToast } from "@/features/monobank/SyncToast.tsx";
import { NotificationsProvider } from "@/features/notifications/notifications.tsx";
import { TransactionDialogProvider } from "@/features/transactions/TransactionDialog.tsx";

import { useApi } from "../api-context.ts";

import { AppShell } from "./AppShell.tsx";
import { useLayout } from "./use-layout.ts";

export function AppLayout({ children }: { children?: ReactNode }) {
  const api = useApi();
  const me = useQuery(meQueryOptions(api));
  const layout = useLayout();
  const monobank = useQuery(monobankQueryOptions(api));

  const user = me.data
    ? { name: me.data.name ?? me.data.email.split("@")[0] ?? me.data.email }
    : undefined;

  return (
    <DisplayCurrencyProvider
      baseCurrency={me.data?.base_currency ?? (me.isError ? "UAH" : undefined)}
    >
      <NotificationsProvider>
        <TransactionDialogProvider>
          <AppShell layout={layout} user={user} monobank={monobank.data?.available !== false}>
            <AccountRestored />

            {me.data ? <VerifyEmailBanner user={me.data} /> : null}

            {children ?? <Outlet />}
          </AppShell>

          <SyncToast />
          <AiConsentDialog />
        </TransactionDialogProvider>
      </NotificationsProvider>
    </DisplayCurrencyProvider>
  );
}
