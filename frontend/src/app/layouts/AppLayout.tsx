import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { DisplayCurrencyProvider } from "@/features/currencies/display-currency.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { useApi } from "../api-context.ts";
import { AppShell } from "./AppShell.tsx";
import { useLayout } from "./use-layout.ts";

/** Layout of every page that needs a signed-in user. */
export function AppLayout() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions(api));
  const layout = useLayout();

  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);

    await api.logout();
    queryClient.clear();

    await router.navigate({ to: "/login" });
  }

  const user = me.data ? { name: me.data.email.split("@")[0] ?? me.data.email } : undefined;

  return (
    <DisplayCurrencyProvider
      baseCurrency={me.data?.base_currency ?? (me.isError ? "UAH" : undefined)}
    >
      <AppShell layout={layout} user={user} onLogout={() => void logout()} loggingOut={loggingOut}>
        <Outlet />
      </AppShell>
    </DisplayCurrencyProvider>
  );
}
