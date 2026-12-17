import { useQuery } from "@tanstack/react-query";
import { Outlet } from "@tanstack/react-router";

import { meQueryOptions } from "@/features/auth/queries.ts";
import { DisplayCurrencyProvider } from "@/features/currencies/display-currency.tsx";
import { NotificationsProvider } from "@/features/notifications/notifications.tsx";
import { TransactionDialogProvider } from "@/features/transactions/TransactionDialog.tsx";

import { useApi } from "../api-context.ts";

import { AppShell } from "./AppShell.tsx";
import { useLayout } from "./use-layout.ts";

export function AppLayout() {
  const api = useApi();
  const me = useQuery(meQueryOptions(api));
  const layout = useLayout();

  const user = me.data
    ? { name: me.data.name ?? me.data.email.split("@")[0] ?? me.data.email }
    : undefined;

  return (
    <DisplayCurrencyProvider
      baseCurrency={me.data?.base_currency ?? (me.isError ? "UAH" : undefined)}
    >
      <NotificationsProvider>
        <TransactionDialogProvider>
          <AppShell layout={layout} user={user}>
            <Outlet />
          </AppShell>
        </TransactionDialogProvider>
      </NotificationsProvider>
    </DisplayCurrencyProvider>
  );
}
