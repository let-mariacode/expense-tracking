import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { type ShellLayout } from "@/app/layouts/use-layout.ts";
import { BalanceLineChart } from "@/components/charts/BalanceLineChart.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { analyticsTrendsQueryOptions } from "@/features/analytics/queries.ts";
import { balanceSeries, fillMonths } from "@/features/analytics/view.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { monobankErrorKey } from "@/features/monobank/errors.ts";
import { monobankQueryKey, monobankQueryOptions } from "@/features/monobank/queries.ts";
import { useCooldown } from "@/features/monobank/use-cooldown.ts";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { walletsQueryKey } from "@/features/wallets/queries.ts";
import { currencySymbol, totalIn } from "@/features/wallets/view.ts";
import { addDays, todayIn } from "@/lib/dates.ts";
import { formatMoney, percentChange, subtractAmounts } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

const HISTORY_DAYS = 30;

const CURRENCIES = ["UAH", "USD", "EUR"] as const;

interface Sync {
  run(): void;
  disabled: boolean;
  label: string | undefined;
  short: string | undefined;
}

export function SyncAction(props: {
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

export function ratesLine(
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

export function CurrencyChoice({ compact }: { compact: boolean }) {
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

export function BalanceCard(props: {
  wallets: readonly Wallet[];
  today: string;
  layout: ShellLayout;
}) {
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
