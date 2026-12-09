import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Outlet, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button.tsx";
import {
  DisplayCurrencyProvider,
  DisplayCurrencySwitcher,
} from "@/features/currencies/display-currency.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { LanguageSwitcher } from "@/i18n/LanguageSwitcher.tsx";
import { ThemeSwitcher } from "@/theme/ThemeSwitcher.tsx";
import { useApi } from "../api-context.ts";

const NAVIGATION = [
  { to: "/transactions", label: "nav.transactions" },
  { to: "/analytics", label: "nav.analytics" },
  { to: "/wallets", label: "nav.wallets" },
  { to: "/imports", label: "nav.imports" },
  { to: "/monobank", label: "nav.monobank" },
  { to: "/categories", label: "nav.categories" },
  { to: "/profile", label: "nav.profile" },
] as const;

/** Layout of every page that needs a signed-in user. */
export function AppLayout() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useQuery(meQueryOptions(api));
  const { t } = useTranslation();

  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);

    await api.logout();
    queryClient.clear();

    await router.navigate({ to: "/login" });
  }

  return (
    <DisplayCurrencyProvider
      baseCurrency={me.data?.base_currency ?? (me.isError ? "UAH" : undefined)}
    >
      <div className="min-h-svh bg-background">
        <header className="border-b bg-background">
          <div className="mx-auto flex min-h-14 max-w-4xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2">
            <Link to="/transactions" className="font-semibold">
              {t("common.appName")}
            </Link>

            <nav aria-label={t("nav.main")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {NAVIGATION.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="text-muted-foreground hover:text-foreground"
                  activeProps={{ className: "text-foreground font-medium" }}
                >
                  {t(item.label)}
                </Link>
              ))}
            </nav>

            <div className="ml-auto flex items-center gap-3 text-sm">
              {me.data ? <span className="text-muted-foreground">{me.data.email}</span> : null}

              <DisplayCurrencySwitcher />

              <LanguageSwitcher />

              <ThemeSwitcher />

              <Button
                variant="outline"
                size="sm"
                onClick={() => void logout()}
                disabled={loggingOut}
              >
                {loggingOut ? t("nav.loggingOut") : t("nav.logout")}
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-4xl p-4">
          <Outlet />
        </main>
      </div>
    </DisplayCurrencyProvider>
  );
}
