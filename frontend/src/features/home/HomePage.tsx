import { useState } from "react";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeftRight, Download, Plus, RefreshCw, Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { CategoryKind, Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { BalanceLineChart } from "@/components/charts/BalanceLineChart.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import {
  analyticsSummaryQueryOptions,
  analyticsTrendsQueryOptions,
} from "@/features/analytics/queries.ts";
import {
  balanceSeries,
  categoryShares,
  fillMonths,
  monthName,
  unmatchedRefunds,
} from "@/features/analytics/view.ts";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { ConvertedAmount } from "@/features/currencies/ConvertedAmount.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { monobankErrorKey } from "@/features/monobank/errors.ts";
import { monobankQueryKey, monobankQueryOptions } from "@/features/monobank/queries.ts";
import { useCooldown } from "@/features/monobank/use-cooldown.ts";
import { useMonobankAvailable } from "@/features/monobank/use-monobank-available.ts";
import { useSyncLabel } from "@/features/monobank/use-sync-label.ts";
import { toQuery } from "@/features/transactions/filters.ts";
import { transactionsQueryOptions } from "@/features/transactions/queries.ts";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { TransactionList } from "@/features/transactions/TransactionList.tsx";
import { walletsQueryKey, walletsQueryOptions } from "@/features/wallets/queries.ts";
import { currencySymbol, totalIn, walletColor } from "@/features/wallets/view.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { addDays, startOfMonth, todayIn } from "@/lib/dates.ts";
import {
  compareAmounts,
  formatMoney,
  percentChange,
  percentOf,
  subtractAmounts,
} from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { ArchivedWallets } from "./ArchivedWallets.tsx";

const CARD = "rounded-24 border border-border bg-card";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

const LINK = cn("rounded-4 text-13 font-bold text-accent-text hover:underline", FOCUS);

const HISTORY_DAYS = 30;

const WALLET_LIMIT = 4;

const RECENT_LIMIT = 5;

const CURRENCIES = ["UAH", "USD", "EUR"] as const;

const TYPE_FILTERS = ["", "expense", "income"] as const;

interface Sync {
  run(): void;
  disabled: boolean;
  /** Replaces the usual text while a sync runs or has to wait. */
  label: string | undefined;
  short: string | undefined;
}

/**
 * A manual Monobank sync; null when there is no working connection to synchronize, and nothing at
 * all when the server is not set up for Monobank.
 */
function SyncAction(props: {
  children: (sync: Sync | null) => React.ReactNode;
  className?: string;
}) {
  const api = useApi();
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const status = useQuery(monobankQueryOptions(api));
  const [cooldown, startCooldown] = useCooldown();

  const sync = useMutation({
    mutationFn: () => api.syncMonobank(0),
    onMutate: startCooldown,

    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: monobankQueryKey });
      await queryClient.invalidateQueries({ queryKey: walletsQueryKey });
    },
  });

  if (!status.data?.available) return null;

  if (!status.data.connected || status.data.status !== "active") return props.children(null);

  const syncing =
    sync.isPending || status.data.accounts.some((account) => !account.archived && account.syncing);

  const waiting = syncing
    ? t("monobank.syncing")
    : cooldown > 0
      ? t("monobank.syncIn", { seconds: cooldown })
      : undefined;

  return (
    <>
      {props.children({
        run: () => sync.mutate(),
        disabled: waiting !== undefined,
        label: waiting,
        short: syncing ? "…" : cooldown > 0 ? t("home.seconds", { seconds: cooldown }) : undefined,
      })}

      {sync.isError ? (
        <div className={cn("w-full", props.className)}>
          <ErrorNotice message={monobankErrorKey(sync.error)} />
        </div>
      ) : null}
    </>
  );
}

/** When the oldest of the exchange rates behind the converted balances was fetched. */
function ratesLine(
  wallets: readonly Wallet[],
  options: { today: string; timeZone: string; locale: string },
) {
  const used = wallets.flatMap((wallet) => {
    const rate = wallet.converted_balance;

    return rate?.status === "ok" && rate.as_of !== null && rate.providers.length > 0 ? [rate] : [];
  });

  const oldest = used.map((rate) => rate.as_of as string).toSorted()[0];

  if (oldest === undefined) return null;

  const { today, timeZone, locale } = options;
  const moment = new Date(oldest);

  const time = moment.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", timeZone });

  const date =
    todayIn(timeZone, moment) === today
      ? null
      : moment.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone });

  const providers = [...new Set(used.flatMap((rate) => rate.providers))].toSorted();

  return { providers, time, date };
}

function CurrencyChoice({ compact }: { compact: boolean }) {
  const { t } = useTranslation();
  const { currency, choose } = useDisplayCurrency();

  return (
    <Segmented
      aria-label={t("home.currency")}
      value={currency ?? ""}
      onValueChange={choose}
      options={CURRENCIES.map((code) => ({
        value: code as string,
        label: compact ? currencySymbol(code) : `${currencySymbol(code)} ${code}`,
      }))}
      className={cn("bg-card", compact && "self-start")}
      itemClassName="h-9 flex-none px-3.5 text-13"
    />
  );
}

function BalanceCard(props: { wallets: readonly Wallet[]; today: string; layout: ShellLayout }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const dialog = useTransactionDialog();
  const { currency = "UAH" } = useDisplayCurrency();

  const mobile = props.layout === "mobile";

  const from = addDays(props.today, 1 - HISTORY_DAYS);

  const trends = useQuery(
    analyticsTrendsQueryOptions(
      api,
      { from, to: props.today, display_currency: currency, exclude_transfers: true },
      "day",
    ),
  );

  const total = totalIn(props.wallets, currency);

  const days = Array.from({ length: HISTORY_DAYS }, (_, index) => addDays(from, index));

  const points = trends.data ? fillMonths(days, trends.data.series) : [];

  const balances = total === null ? [] : balanceSeries(total, points);

  const first = balances[0];
  const start = first === undefined ? null : subtractAmounts(first, points[0]?.net ?? "0");

  const change = total === null || start === null ? null : percentChange(total, start);

  const action = "h-11.5 flex-1 rounded-14 border-border-strong";

  return (
    <section
      aria-label={t("home.balance")}
      className={cn(
        "flex min-w-0 flex-col rounded-24 border border-border bg-gradient-wallet",
        mobile ? "gap-3.5 p-5" : "gap-5 p-7",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-2">
          <span className="text-14 font-semibold text-muted-foreground">
            {mobile ? t("home.balance") : t("home.totalBalance", { count: props.wallets.length })}
          </span>

          <span
            className={cn(
              "leading-none font-extrabold tracking-display tabular-nums",
              mobile ? "text-40" : "text-44",
            )}
          >
            {total === null ? "—" : formatMoney(total, currency, { locale: i18n.language })}
          </span>
        </div>

        {change === null ? null : (
          <span className="rounded-pill bg-accent-from/14 px-3 py-1.5 text-13 font-bold text-accent-text">
            {/* A change that rounds to nothing is neither a rise nor a fall. */}
            {change === "0" ? "" : change.startsWith("-") ? "▼ " : "▲ +"}
            {t("home.monthChange", { change: change.replace(/^-/, "") })}
          </span>
        )}
      </div>

      {total === null ? (
        <p className="text-13 text-warning">{t("home.rateUnavailable")}</p>
      ) : points.length > 0 ? (
        <BalanceLineChart
          label={t("home.chart")}
          height={mobile ? 70 : 120}
          series={points.map((point, index) => ({
            date: point.key,
            balance: balances[index] ?? "0",
          }))}
        />
      ) : (
        <Skeleton className={cn("rounded-14", mobile ? "h-17.5" : "h-30")} />
      )}

      {mobile ? (
        <CurrencyChoice compact />
      ) : (
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" className={action} onClick={() => dialog.openAs("income")}>
            {t("home.topUp")}
          </Button>

          <Button variant="secondary" className={action} onClick={() => dialog.openAs("transfer")}>
            {t("home.transfer")}
          </Button>

          <Button asChild variant="secondary" className={action}>
            <Link to="/imports">{t("home.importStatement")}</Link>
          </Button>

          <SyncAction>
            {(sync) =>
              sync ? (
                <Button
                  variant="secondary"
                  className={action}
                  disabled={sync.disabled}
                  onClick={sync.run}
                >
                  {sync.label ?? t("home.sync")}
                </Button>
              ) : (
                <Button asChild variant="secondary" className={action}>
                  <Link to="/monobank">{t("home.sync")}</Link>
                </Button>
              )
            }
          </SyncAction>
        </div>
      )}
    </section>
  );
}

function QuickTiles() {
  const { t } = useTranslation();
  const dialog = useTransactionDialog();

  const tile = cn(
    "flex min-h-19 flex-col items-center justify-center gap-2 rounded-18 border border-border bg-card text-12 font-bold",
    FOCUS,
  );

  const icon = "size-5.5 text-accent-icon";

  const monobankAvailable = useMonobankAvailable();

  return (
    <div className={cn("grid gap-2.5", monobankAvailable ? "grid-cols-4" : "grid-cols-3")}>
      <button type="button" className={tile} onClick={dialog.openAdd}>
        <Plus aria-hidden className={icon} />
        {t("home.add")}
      </button>

      <button type="button" className={tile} onClick={() => dialog.openAs("transfer")}>
        <ArrowLeftRight aria-hidden className={icon} />
        {t("home.transfer")}
      </button>

      <Link to="/imports" className={tile}>
        <Download aria-hidden className={icon} />
        {t("home.importShort")}
      </Link>

      <SyncAction className="col-span-4">
        {(sync) =>
          sync ? (
            <button
              type="button"
              className={cn(tile, "disabled:text-muted-soft")}
              disabled={sync.disabled}
              onClick={sync.run}
            >
              <RefreshCw aria-hidden className={icon} />
              {sync.short ?? t("home.syncShort")}
            </button>
          ) : (
            <Link to="/monobank" className={tile}>
              <RefreshCw aria-hidden className={icon} />
              {t("home.syncShort")}
            </Link>
          )
        }
      </SyncAction>
    </div>
  );
}

function Spending({ today }: { today: string }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const { currency = "UAH" } = useDisplayCurrency();
  const categories = useQuery(categoriesQueryOptions(api));

  const summary = useQuery(
    analyticsSummaryQueryOptions(api, {
      from: startOfMonth(today),
      to: today,
      display_currency: currency,
      exclude_transfers: true,
    }),
  );

  if (!summary.data || !categories.data) return <Skeleton className="min-h-60 rounded-24" />;

  const display = summary.data.display_currency;

  const money = (amount: string) =>
    formatMoney(amount, display, { locale: i18n.language, trimWhole: true });

  const nameOf = (id: string | null) => {
    if (id === null) return t("analytics.uncategorized");

    const category = categories.data.find((candidate) => candidate.id === id);

    return category ? categoryName(category, t) : t("analytics.unknownCategory");
  };

  const shares = categoryShares(summary.data.expense_categories, nameOf, t("home.other"));

  const largest = shares.reduce(
    (max, share) => (compareAmounts(share.total, max) > 0 ? share.total : max),
    "0",
  );

  const refunded = unmatchedRefunds(summary.data.expense_categories);

  const month = t(
    `analytics.monthsNom.${monthName(today.slice(0, 7))}` as "analytics.monthsNom.m01",
  );

  const title = t("home.spending", {
    month: i18n.language === "uk" ? month.toLocaleLowerCase("uk") : month,
  });

  return (
    <section aria-label={title} className={cn(CARD, "flex min-w-0 flex-col gap-4 p-6")}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-18 font-extrabold">{title}</h2>

        <span className="text-13 text-muted-foreground tabular-nums">
          {money(summary.data.total_expenses)}
        </span>
      </div>

      {shares.length === 0 ? (
        <p className="text-14 text-muted-foreground">{t("home.noSpending")}</p>
      ) : null}

      {shares.map((share) => (
        <div key={share.key} className="grid gap-1.75">
          <div className="flex justify-between gap-3 text-13 font-semibold">
            <span className="truncate">{share.name}</span>

            <span className="text-muted-foreground tabular-nums">{money(share.total)}</span>
          </div>

          <div aria-hidden className="h-2 overflow-hidden rounded-pill bg-sidebar-border">
            <div
              className={cn("h-full rounded-pill", share.swatch)}
              style={{ width: `${percentOf(share.total, largest) ?? "0"}%` }}
            />
          </div>
        </div>
      ))}

      {refunded === null ? null : (
        <p className="flex justify-between gap-3 text-13 text-muted-foreground">
          <span>{t("analytics.refunds")}</span>

          <span className="font-bold tabular-nums">{money(refunded)}</span>
        </p>
      )}
    </section>
  );
}

function WalletTile(props: { wallet: Wallet; compact: boolean; syncLabel: string }) {
  const { wallet, compact } = props;
  const { t, i18n } = useTranslation();

  return (
    <Link
      to="/wallets"
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-20 border border-border bg-card hover:border-border-hover",
        compact ? "w-39 flex-none p-4" : "p-4.5",
        FOCUS,
      )}
    >
      <span className={cn("flex gap-2.5", compact ? "flex-col" : "items-center")}>
        <span
          aria-hidden
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-13 text-14 font-extrabold",
            walletColor(wallet.id),
          )}
        >
          {currencySymbol(wallet.currency)}
        </span>

        <span className="truncate text-13 font-bold text-chip-foreground">{wallet.name}</span>
      </span>

      <span className={cn("font-extrabold tabular-nums", compact ? "text-18" : "text-22")}>
        {formatMoney(wallet.balance, wallet.currency, { locale: i18n.language })}
      </span>

      {compact ? null : wallet.converted_balance &&
        wallet.converted_balance.currency !== wallet.currency ? (
        <ConvertedAmount
          conversion={wallet.converted_balance}
          originalCurrency={wallet.currency}
          live
          plain
          className="text-12 text-muted-soft"
        />
      ) : (
        <span className="text-12 text-muted-foreground">
          {wallet.source === "monobank" ? props.syncLabel : t("wallets.sync.manualShort")}
        </span>
      )}
    </Link>
  );
}

function Wallets({ wallets, layout }: { wallets: readonly Wallet[]; layout: ShellLayout }) {
  const { t } = useTranslation();

  const mobile = layout === "mobile";
  const syncLabel = useSyncLabel(wallets);

  return (
    <section aria-label={t("home.wallets")} className="grid min-w-0 gap-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-18 font-extrabold">{t("home.wallets")}</h2>

        <Link to="/wallets" className={LINK}>
          {t("home.allWallets")}
        </Link>
      </div>

      <div
        className={cn(
          mobile
            ? "-mx-5 flex gap-3 overflow-x-auto px-5 [scrollbar-width:none]"
            : "grid grid-cols-2 gap-4",
          layout === "desktop" && "grid-cols-4",
        )}
      >
        {(mobile ? wallets : wallets.slice(0, WALLET_LIMIT)).map((wallet) => (
          <WalletTile
            key={wallet.id}
            wallet={wallet}
            compact={mobile}
            syncLabel={syncLabel(wallet, true)}
          />
        ))}
      </div>
    </section>
  );
}

function Recent({ wallets, layout }: { wallets: readonly Wallet[]; layout: ShellLayout }) {
  const api = useApi();
  const router = useRouter();
  const { t } = useTranslation();
  const { currency } = useDisplayCurrency();
  const categories = useQuery(categoriesQueryOptions(api));
  const [type, setType] = useState<"" | CategoryKind>("");

  const transactions = useInfiniteQuery({
    ...transactionsQueryOptions(
      api,
      toQuery(
        { search: "", walletId: "", categoryId: "", type, flag: "", from: "", to: "" },
        "",
        currency,
      ),
    ),
    enabled: currency !== undefined,
    placeholderData: (data) => data,
  });

  const rows = transactions.data?.pages[0]?.transactions.slice(0, RECENT_LIMIT);

  const mobile = layout === "mobile";

  const title = mobile ? t("home.transactions") : t("home.recent");

  return (
    <section aria-label={title} className={cn(CARD, mobile ? "px-4 py-2" : "px-6 py-2")}>
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 pb-1">
        <h2 className="text-18 font-extrabold">{title}</h2>

        {mobile ? (
          <Link to="/transactions" className={LINK}>
            {t("home.all")}
          </Link>
        ) : (
          <div className="flex gap-2">
            {TYPE_FILTERS.map((value) => (
              <Chip
                key={value}
                variant={type === value ? "selected" : "default"}
                onClick={() => setType(value)}
              >
                {value === ""
                  ? t("transactions.filters.all")
                  : t(`transactions.filters.kinds.${value}`)}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {!rows || !categories.data ? (
        <Skeleton className="my-3 h-40 rounded-14" />
      ) : rows.length === 0 ? (
        <p className="py-4 text-14 text-muted-foreground">{t("home.noTransactions")}</p>
      ) : (
        <TransactionList
          rows={rows}
          wallets={wallets}
          categories={categories.data}
          selectedId={undefined}
          onSelect={() => void router.navigate({ to: "/transactions" })}
          compact={mobile}
        />
      )}
    </section>
  );
}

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
