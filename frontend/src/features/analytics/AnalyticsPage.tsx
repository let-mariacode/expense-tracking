import { useEffect, useState } from "react";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChartPie } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Category } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { MultiSelectDropdown } from "@/components/ui/dropdown-panel.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { toQuery } from "@/features/transactions/filters.ts";
import { transactionsQueryOptions } from "@/features/transactions/queries.ts";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { categoryOf, transactionTitle } from "@/features/transactions/view.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";
import { totalIn } from "@/features/wallets/view.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { daysInRange, todayIn } from "@/lib/dates.ts";
import { divideAmount, formatMoney, formatThousands, percentOf } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { BalanceChart, MonthBars } from "./AnalyticsCharts.tsx";
import { analyticsSummaryQueryOptions, analyticsTrendsQueryOptions } from "./queries.ts";
import {
  balanceSeries,
  categoryChanges,
  categoryShares,
  fillMonths,
  monthKeys,
  monthName,
  monthRange,
  movement,
  PERIOD_MONTHS,
  PERIODS,
  previousMonth,
  rangeChange,
  savingsRate,
  shortDay,
  shortMonth,
  topExpenses,
  type Direction,
  type PeriodKey,
} from "./view.ts";

const CARD = "rounded-24 border border-border bg-card";

const MAX_PAGES = 20;

export function AnalyticsPage() {
  const api = useApi();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));

  if (me.isError) {
    return (
      <ErrorCard
        title={t("analytics.loadError")}
        actions={
          <Button variant="secondary" onClick={() => void me.refetch()}>
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(me.error))}
      </ErrorCard>
    );
  }

  if (!me.data) return <Loading layout="desktop" />;

  return <Dashboard key={me.data.timezone} timezone={me.data.timezone} />;
}

function Loading({ layout }: { layout: ShellLayout }) {
  return (
    <div aria-hidden className="grid gap-5">
      <Skeleton className="h-10 w-60 rounded-12" />

      <div className={cn("grid gap-4", layout === "desktop" ? "grid-cols-4" : "grid-cols-2")}>
        {Array.from({ length: layout === "mobile" ? 2 : 4 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-20" />
        ))}
      </div>

      <Skeleton className="h-80 rounded-24" />

      <Skeleton className="h-80 rounded-24" />
    </div>
  );
}

function MovementNote(props: {
  kind: "expenses" | "income";
  direction: Direction;
  percent: string;
  month: string;
  short: boolean;
}) {
  const { t } = useTranslation();

  if (props.direction === "same") {
    return <p className="text-12 font-bold text-muted-foreground">{t("analytics.kpi.same")}</p>;
  }

  const good = props.kind === "expenses" ? props.direction === "less" : props.direction === "more";

  const key = props.short
    ? props.direction === "less"
      ? "expLessShort"
      : "expMoreShort"
    : props.kind === "expenses"
      ? props.direction === "less"
        ? "expLess"
        : "expMore"
      : props.direction === "less"
        ? "incLess"
        : "incMore";

  return (
    <p
      className={cn(
        "font-bold",
        props.short ? "text-11" : "text-12",
        good ? "text-accent-text" : "text-danger-foreground",
      )}
    >
      {t(`analytics.kpi.${key}`, { n: props.percent, month: props.month })}
    </p>
  );
}

function Kpi(props: {
  label: string;
  value: string;
  compact: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "grid content-start gap-1.5 border border-border bg-card",
        props.compact ? "rounded-18 px-4 py-3.5" : "rounded-20 px-5 py-4.5",
      )}
    >
      <span
        className={cn("font-semibold text-muted-foreground", props.compact ? "text-12" : "text-13")}
      >
        {props.label}
      </span>

      <span className={cn("font-extrabold tabular-nums", props.compact ? "text-18" : "text-24")}>
        {props.value}
      </span>

      {props.children}
    </div>
  );
}

function Dashboard({ timezone }: { timezone: string }) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const layout: ShellLayout = useLayout();
  const dialog = useTransactionDialog();
  const { currency } = useDisplayCurrency();

  const locale = i18n.language;

  const today = todayIn(timezone);
  const [period, setPeriod] = useState<PeriodKey>("m6");
  const [chosen, setChosen] = useState<string>();
  const [walletId, setWalletId] = useState("");

  const keys = monthKeys(today, PERIOD_MONTHS[period]);

  const selected = chosen && keys.includes(chosen) ? chosen : (keys.at(-1) ?? today.slice(0, 7));

  const previous = previousMonth(selected);
  const selectedRange = monthRange(selected, today);
  const previousRange = monthRange(previous, today);

  const scope = walletId ? { wallet_id: walletId } : {};
  const base = currency ? { display_currency: currency, exclude_transfers: true, ...scope } : null;
  const enabled = base !== null;
  const fallback = { display_currency: "UAH", exclude_transfers: true, ...scope };

  const trends = useQuery({
    ...analyticsTrendsQueryOptions(
      api,
      { from: `${keys[0] ?? selected}-01`, to: today, ...(base ?? fallback) },
      "month",
    ),
    enabled,
    placeholderData: (data) => data,
  });

  // Transfers change what one wallet holds, so its balance history has to include them.
  const walletTrends = useQuery({
    ...analyticsTrendsQueryOptions(
      api,
      {
        from: `${keys[0] ?? selected}-01`,
        to: today,
        ...(base ?? fallback),
        exclude_transfers: false,
      },
      "month",
    ),
    enabled: enabled && walletId !== "",
  });

  const summary = useQuery({
    ...analyticsSummaryQueryOptions(api, { ...selectedRange, ...(base ?? fallback) }),
    enabled,
    placeholderData: (data) => data,
  });

  const before = useQuery({
    ...analyticsSummaryQueryOptions(api, { ...previousRange, ...(base ?? fallback) }),
    enabled,
    placeholderData: (data) => data,
  });

  const categories = useQuery(categoriesQueryOptions(api));
  const wallets = useQuery({ ...walletsQueryOptions(api, currency), enabled });

  const expenseRows = useInfiniteQuery({
    ...transactionsQueryOptions(
      api,
      toQuery(
        {
          search: "",
          walletId,
          categoryId: "",
          type: "expense",
          flag: "",
          from: selectedRange.from,
          to: selectedRange.to,
        },
        "",
        currency,
      ),
    ),
    enabled,
  });

  const refundRows = useInfiniteQuery({
    ...transactionsQueryOptions(
      api,
      toQuery(
        {
          search: "",
          walletId,
          categoryId: "",
          type: "income",
          flag: "",
          from: selectedRange.from,
          to: selectedRange.to,
        },
        "",
        currency,
      ),
    ),
    enabled,
  });

  const refundPages = refundRows.data?.pages.length ?? 0;

  useEffect(() => {
    if (refundRows.hasNextPage && !refundRows.isFetchingNextPage && refundPages < MAX_PAGES) {
      void refundRows.fetchNextPage();
    }
  }, [refundRows, refundPages]);

  const pages = expenseRows.data?.pages.length ?? 0;

  useEffect(() => {
    if (expenseRows.hasNextPage && !expenseRows.isFetchingNextPage && pages < MAX_PAGES) {
      void expenseRows.fetchNextPage();
    }
  }, [expenseRows, pages]);

  const failed = [trends, walletTrends, summary, categories, wallets].find(
    (result) => result.isError,
  );

  if (failed) {
    return (
      <ErrorCard
        title={t("analytics.loadError")}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void trends.refetch();
              if (walletId) void walletTrends.refetch();
              void summary.refetch();
              void before.refetch();
              void categories.refetch();
              void wallets.refetch();
            }}
          >
            {t("common.retry")}
          </Button>
        }
      >
        {t(errorMessageKey(failed.error))}
      </ErrorCard>
    );
  }

  if (!trends.data || !summary.data || !categories.data || !currency) {
    return <Loading layout={layout} />;
  }

  const points = fillMonths(keys, trends.data.series);

  const display = trends.data.display_currency;
  const mobile = layout === "mobile";
  const desktop = layout === "desktop";

  const empty = points.every((point) => Number(point.income) === 0 && Number(point.expenses) === 0);

  const currencyWords = ["UAH", "USD", "EUR"].includes(display)
    ? t(`analytics.currencyIn.${display as "UAH"}`)
    : t("analytics.currencyIn.other", { code: display });

  const walletList = (wallets.data ?? []).filter((wallet) => !wallet.archived);
  const wallet = walletList.find((item) => item.id === walletId);

  const header = (
    <header className={cn("flex flex-wrap items-start justify-between gap-4", mobile && "px-0")}>
      <div className="grid gap-1">
        <h1 className={cn("font-extrabold tracking-brand", mobile ? "text-26" : "text-28")}>
          {t("analytics.title")}
        </h1>

        {mobile ? null : (
          <p className="text-14 text-muted-foreground">
            {wallet
              ? t("analytics.walletSubtitle", { wallet: wallet.name, currency: currencyWords })
              : t("analytics.subtitle", { currency: currencyWords })}
          </p>
        )}
      </div>

      {mobile ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Segmented<PeriodKey>
            aria-label={t("analytics.scope")}
            value={period}
            onValueChange={(next) => {
              setPeriod(next);
              setChosen(undefined);
            }}
            options={PERIODS.map((value) => ({
              value,
              label: t(`analytics.periodNames.${value}`),
            }))}
            className="bg-card"
            itemClassName="h-auto flex-none px-4 py-2.25 text-13"
          />

          <MultiSelectDropdown
            label={wallet ? wallet.name : t("transactions.filters.allWallets")}
            allLabel={t("transactions.filters.allWallets")}
            values={walletId ? [walletId] : []}
            onValuesChange={(next) => setWalletId(next.find((id) => id !== walletId) ?? "")}
            options={walletList.map((item) => ({
              value: item.id,
              label: item.name,
              hint: formatMoney(item.balance, item.currency, { locale }),
            }))}
          />
        </div>
      )}
    </header>
  );

  if (empty) {
    return (
      <div className="grid gap-5">
        {header}

        <EmptyState
          icon={ChartPie}
          tone="teal"
          title={t("analytics.emptyTitle")}
          actions={
            <>
              <Button type="button" className="h-11" onClick={() => dialog.openAdd()}>
                + {t("analytics.add")}
              </Button>

              <Button asChild variant="secondary" className="h-11">
                <Link to="/imports">{t("analytics.importStatement")}</Link>
              </Button>
            </>
          }
        >
          {t("analytics.emptyText")}
        </EmptyState>
      </div>
    );
  }

  const point = points.find((item) => item.key === selected) ?? points[points.length - 1];
  const income = summary.data.total_income;
  const expenses = summary.data.total_expenses;

  const saved = savingsRate(income, expenses);
  const days = daysInRange(selectedRange.from, selectedRange.to);

  const monthWord = (key: string, form: "monthsNom" | "monthsLoc" | "monthsIns") =>
    t(`analytics.${form}.${monthName(key)}` as "analytics.monthsNom.m01");

  const money = (amount: string) => formatMoney(amount, display, { locale, trimWhole: true });

  const prev = before.data && before.data.from === previousRange.from ? before.data : undefined;

  const expenseMove = movement(expenses, prev?.total_expenses);
  const incomeMove = movement(income, prev?.total_income);

  const nameOf = (id: string | null) => {
    if (id === null) return t("analytics.uncategorized");

    const category = categories.data.find((candidate: Category) => candidate.id === id);

    return category ? categoryName(category, t) : t("analytics.unknownCategory");
  };

  const kpis = (
    <div
      className={cn(
        "grid",
        desktop ? "grid-cols-4 gap-4" : "grid-cols-2",
        !desktop && (mobile ? "gap-3" : "gap-4"),
      )}
    >
      <Kpi
        compact={mobile}
        label={t("analytics.kpi.expensesIn", { month: monthWord(selected, "monthsNom") })}
        value={money(expenses)}
      >
        {expenseMove ? (
          <MovementNote
            kind="expenses"
            {...expenseMove}
            month={monthWord(previous, "monthsLoc")}
            short={mobile}
          />
        ) : null}
      </Kpi>

      <Kpi
        compact={mobile}
        label={t("analytics.kpi.incomeIn", { month: monthWord(selected, "monthsNom") })}
        value={money(income)}
      >
        {incomeMove ? (
          <MovementNote
            kind="income"
            {...incomeMove}
            month={monthWord(previous, "monthsLoc")}
            short={mobile}
          />
        ) : null}
      </Kpi>

      {mobile ? null : (
        <>
          <Kpi
            compact={false}
            label={t("analytics.kpi.savings")}
            value={saved === null ? "—" : `${saved.replace("-", "−")}%`}
          >
            <p className="text-12 text-muted-foreground">{t("analytics.kpi.savedNote")}</p>
          </Kpi>

          <Kpi
            compact={false}
            label={t("analytics.kpi.perDay")}
            value={money(divideAmount(expenses, Math.max(1, days)))}
          >
            <p className="text-12 text-muted-foreground">
              {t("analytics.kpi.perDayNote", { count: days })}
            </p>
          </Kpi>
        </>
      )}
    </div>
  );

  const readout = point ? (
    <p
      className="rounded-14 bg-field px-4 py-3 text-14 tabular-nums text-chip-foreground"
      aria-live="polite"
    >
      <b className="text-selected-foreground">{shortMonth(point.key, locale)}:</b>{" "}
      {t("analytics.chart.readout", {
        income: formatThousands(point.income, display, locale),
        expenses: formatThousands(point.expenses, display, locale),
        saved:
          savingsRate(point.income, point.expenses) === null
            ? "—"
            : `${savingsRate(point.income, point.expenses)?.replace("-", "−")}%`,
      })}
    </p>
  ) : null;

  const legend = (short: boolean) => (
    <div
      className={cn(
        "flex items-center font-semibold text-chip-foreground",
        short ? "gap-3 text-12" : "gap-4 text-13",
      )}
    >
      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={cn("bg-accent-from", short ? "size-2.25 rounded-3" : "size-2.5 rounded-3")}
        />
        {t(short ? "analytics.chart.incomeShort" : "analytics.chart.income")}
      </span>

      <span className="flex items-center gap-1.5">
        <span
          aria-hidden
          className={cn("bg-indigo", short ? "size-2.25 rounded-3" : "size-2.5 rounded-3")}
        />
        {t(short ? "analytics.chart.expensesShort" : "analytics.chart.expenses")}
      </span>
    </div>
  );

  const barsCard = (
    <section
      aria-label={t("analytics.chart.title")}
      className={cn(
        "grid content-start",
        mobile
          ? "gap-3.5 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[3_1_30rem] gap-4 p-6`,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={cn("font-extrabold", mobile ? "text-16" : "text-18")}>
          {t("analytics.chart.title")}
        </h2>

        {legend(mobile)}
      </div>

      {mobile ? null : readout}

      <MonthBars
        points={points}
        selected={selected}
        onSelect={setChosen}
        currency={display}
        compact={mobile}
      />
    </section>
  );

  const shares = categoryShares(
    summary.data.expense_categories,
    expenses,
    nameOf,
    t("analytics.where.other"),
  );

  const changes = prev
    ? categoryChanges(summary.data.expense_categories, prev.expense_categories)
    : [];

  const insight =
    changes.length > 0
      ? changes
          .map((change) =>
            change.direction === "same"
              ? `${nameOf(change.id)} ${t("analytics.where.same")}`
              : `${nameOf(change.id)} ${change.direction === "more" ? "+" : "−"}${change.percent}%`,
          )
          .join(", ")
      : null;

  const categoriesCard = (
    <section
      aria-label={t("analytics.where.title")}
      className={cn(
        "grid content-start",
        mobile
          ? "gap-3.5 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[2_1_20rem] gap-4 p-6`,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className={cn("font-extrabold", mobile ? "text-16" : "text-18")}>
          {t("analytics.where.title")}
        </h2>

        {mobile ? null : (
          <span className="text-13 text-muted-foreground">{monthWord(selected, "monthsNom")}</span>
        )}
      </div>

      {shares.length === 0 ? (
        <p className="text-14 text-muted-foreground">{t("analytics.noExpenses")}</p>
      ) : (
        <>
          <div
            aria-hidden
            className={cn("flex gap-0.5 overflow-hidden rounded-pill", mobile ? "h-3" : "h-3.5")}
          >
            {shares.map((share) => (
              <span
                key={share.key}
                className={share.swatch}
                style={{
                  flexGrow: Number(percentOf(share.total, expenses) ?? 0) || 1,
                  flexBasis: 0,
                }}
              />
            ))}
          </div>

          <ul className={cn("grid", mobile ? "gap-2.5" : "gap-3")}>
            {shares.map((share) => (
              <li key={share.key} className="flex items-center gap-3">
                <span aria-hidden className={cn("size-3 shrink-0 rounded-4", share.swatch)} />

                <span
                  className={cn(
                    "min-w-0 flex-1 truncate font-bold",
                    mobile ? "text-13" : "text-14",
                  )}
                >
                  {share.name}
                </span>

                <span
                  className={cn(
                    "tabular-nums text-muted-foreground",
                    mobile ? "text-12" : "text-13",
                  )}
                >
                  {share.percent}%
                </span>

                <span
                  className={cn(
                    "text-right font-bold tabular-nums",
                    mobile ? "w-19 text-13" : "w-21 text-14",
                  )}
                >
                  {money(share.total)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {mobile || insight === null ? null : (
        <div className="mt-auto grid gap-1 rounded-14 bg-field px-4 py-3.5">
          <span className="text-12 font-semibold text-muted-foreground">
            {t("analytics.where.compare", { month: monthWord(previous, "monthsIns") })}
          </span>

          <span className="text-14 leading-normal font-bold">{insight}</span>
        </div>
      )}
    </section>
  );

  const total = totalIn(wallet ? [wallet] : walletList, display);

  const history = walletId
    ? walletTrends.data && fillMonths(keys, walletTrends.data.series)
    : points;

  const balances = total === null || !history ? null : balanceSeries(total, history);

  const change = rangeChange(history ?? points);
  const negative = change.startsWith("-");

  const changeText = `${negative ? "" : "+"}${formatThousands(change, display, locale)}`;

  const balanceCard = (
    <section
      aria-label={t("analytics.balance.title")}
      className={cn(
        "grid content-start",
        mobile
          ? "gap-3 rounded-22 border border-border bg-card p-4.5"
          : `${CARD} flex-[3_1_30rem] gap-3 p-6`,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className={cn("font-extrabold", mobile ? "text-16" : "text-18")}>
          {t(mobile ? "analytics.balance.short" : "analytics.balance.title")}
        </h2>

        {balances ? (
          <span
            className={cn(
              "font-bold",
              mobile ? "text-12" : "text-13",
              negative ? "text-danger-foreground" : "text-accent-text",
            )}
          >
            {t("analytics.balance.change", { amount: changeText, count: points.length })}
          </span>
        ) : null}
      </div>

      {balances ? (
        <BalanceChart
          months={points.map((item) => item.key)}
          balances={balances}
          currency={display}
          compact={mobile}
        />
      ) : (
        <p className="text-14 text-muted-foreground">{t("analytics.balance.unavailable")}</p>
      )}
    </section>
  );

  const tops = topExpenses(
    expenseRows.data?.pages.flatMap((page) => page.transactions) ?? [],
    display,
    5,
    refundRows.data?.pages.flatMap((page) => page.transactions) ?? [],
  );

  const topCard = mobile ? null : (
    <section
      aria-label={t("analytics.top.title")}
      className={cn(CARD, "grid flex-[2_1_20rem] content-start gap-1.5 p-6")}
    >
      <h2 className="mb-1.5 text-18 font-extrabold">{t("analytics.top.title")}</h2>

      <ol>
        {tops.map((entry, index) => (
          <li
            key={entry.transaction.id}
            className="flex items-center gap-3 border-t border-sidebar-border py-2.5"
          >
            <span className="w-7 text-13 font-bold text-muted-soft">{index + 1}</span>

            <span className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate text-14 font-bold">
                {transactionTitle(entry.transaction, t)}
              </span>

              <span className="truncate text-12 text-muted-foreground">
                {[
                  categoryOf(entry.transaction, categories.data, t),
                  shortDay(entry.transaction.occurred_at, locale, timezone),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>

            <span className="text-14 font-bold tabular-nums">
              {formatMoney(entry.amount, display, { locale, trimWhole: true })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );

  const unconverted = summary.data.unconverted;

  const notice =
    unconverted.count > 0 ? (
      <output className="block rounded-14 border border-amber-300 bg-amber-50 p-3 text-14 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
        <p className="font-medium">
          {t("analytics.unconverted.title", { count: unconverted.count })}
        </p>

        <p>{t("analytics.unconverted.explanation")}</p>

        <ul className="mt-1 list-disc pl-5">
          {unconverted.by_currency.map((entry) => (
            <li key={entry.currency}>
              {t("analytics.unconverted.line", { currency: entry.currency, count: entry.count })}
              {" — "}
              {t(`conversion.reasons.${entry.reason}`)}
            </li>
          ))}
        </ul>
      </output>
    ) : null;

  if (mobile) {
    return (
      <div className="grid gap-3.5">
        {header}

        <fieldset
          className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0"
          aria-label={t("analytics.scope")}
        >
          {PERIODS.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => {
                setPeriod(value);
                setChosen(undefined);
              }}
              className={cn(
                "rounded-pill px-4 py-2.25 text-13 outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
                period === value
                  ? "bg-segment-active font-bold text-selected-foreground"
                  : "border border-border font-semibold text-muted-foreground",
              )}
            >
              {t(`analytics.periodNames.${value}`)}
            </button>
          ))}
        </fieldset>

        {kpis}

        {notice}

        {barsCard}

        {categoriesCard}

        {balanceCard}
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      {header}

      {kpis}

      {notice}

      <div className="flex flex-wrap items-stretch gap-5">
        {barsCard}

        {categoriesCard}
      </div>

      <div className="flex flex-wrap items-start gap-5">
        {balanceCard}

        {topCard}
      </div>
    </div>
  );
}
