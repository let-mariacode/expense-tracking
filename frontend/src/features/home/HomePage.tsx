import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { useLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { todayIn } from "@/lib/dates.ts";
import { cn } from "@/lib/utils.ts";

import { ArchivedWallets } from "./ArchivedWallets.tsx";
import { ratesLine, CurrencyChoice, BalanceCard } from "./BalanceCard.tsx";
import { QuickTiles } from "./QuickTiles.tsx";
import { Recent } from "./Recent.tsx";
import { Spending } from "./Spending.tsx";
import { Wallets } from "./Wallets.tsx";

export function HomePage() {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const layout = useLayout();
  const dialog = useTransactionDialog();
  const me = useQuery(meQueryOptions(api));
  const { currency } = useDisplayCurrency();

  const wallets = useQuery({
    ...walletsQueryOptions(api, currency),
    enabled: currency !== undefined,
    placeholderData: (data) => data,
  });

  if (wallets.isError) {
    return (
      <ErrorCard
        title={t("home.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void wallets.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(wallets.error))}
      </ErrorCard>
    );
  }

  if (!wallets.data || (!me.data && !me.isError)) {
    return (
      <div aria-hidden className="grid gap-5">
        <Skeleton className="h-12 w-72 rounded-12" />
        <Skeleton className="h-80 rounded-24" />
        <Skeleton className="h-40 rounded-24" />
      </div>
    );
  }

  const today = todayIn(me.data?.timezone ?? "Europe/Kyiv");

  const name = me.data ? (me.data.name ?? me.data.email.split("@")[0]) : undefined;

  const active = wallets.data.filter((wallet) => !wallet.archived);

  const mobile = layout === "mobile";
  const desktop = layout === "desktop";

  const date = new Date(`${today}T00:00:00Z`).toLocaleDateString(i18n.language, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const rates = ratesLine(active, {
    today,
    timeZone: me.data?.timezone ?? "Europe/Kyiv",
    locale: i18n.language,
  });

  const source = rates?.providers
    .map((provider) => (provider === "nbu" ? t("home.nbu") : "Monobank"))
    .join(", ");

  const ratesNote = !rates
    ? null
    : rates.date === null
      ? t("home.ratesAt", { source, time: rates.time })
      : t("home.ratesOn", { source, date: rates.date, time: rates.time });

  const header = mobile ? null : (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="grid gap-1">
        <h1 className="text-28 font-extrabold tracking-brand">
          {name ? t("home.greeting", { name }) : t("home.greetingAnonymous")}
        </h1>

        <span className="text-14 text-muted-foreground">
          {ratesNote ? `${date} · ${ratesNote}` : date}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <CurrencyChoice compact={false} />

        <Button className="h-11 px-5" onClick={dialog.openAdd}>
          <Plus aria-hidden className="size-4" />
          {t("shell.addTransaction")}
        </Button>
      </div>
    </header>
  );

  if (active.length === 0 && wallets.data.length > 0) {
    return (
      <div className="grid gap-6">
        {header}

        <ArchivedWallets wallets={wallets.data} />
      </div>
    );
  }

  if (active.length === 0) {
    return (
      <div className="grid gap-6">
        {header}

        <EmptyState
          icon={WalletIcon}
          tone="teal"
          title={t("home.emptyTitle")}
          actions={
            <Button asChild className="h-11">
              <Link to="/wallets">{t("home.createWallet")}</Link>
            </Button>
          }
        >
          {t("home.emptyText")}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className={cn("grid min-w-0 gap-6", mobile && "gap-4")}>
      {header}

      <div className={cn("grid gap-5", desktop && "grid-cols-3")}>
        <div className={cn("grid min-w-0", desktop && "col-span-2")}>
          <BalanceCard wallets={active} today={today} layout={layout} />
        </div>

        {desktop ? <Spending today={today} /> : null}
      </div>

      {mobile ? <QuickTiles /> : null}

      <Wallets wallets={active} layout={layout} />

      {layout === "tablet" ? <Spending today={today} /> : null}

      <Recent wallets={active} layout={layout} />
    </div>
  );
}
