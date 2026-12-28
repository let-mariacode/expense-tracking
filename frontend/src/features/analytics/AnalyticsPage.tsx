import { useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChartPie } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Category } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { useLayout, type ShellLayout } from "@/app/layouts/use-layout.ts";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { ErrorCard } from "@/components/ui/error-state.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { categoryName } from "@/features/categories/category-names.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { totalIn } from "@/features/wallets/view.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { daysInRange, todayIn } from "@/lib/dates.ts";
import { cn } from "@/lib/utils.ts";

import { AnalyticsHeader, PeriodChips } from "./AnalyticsHeader.tsx";
import { BalanceHistoryCard } from "./BalanceHistoryCard.tsx";
import { CategoriesBreakdownCard } from "./CategoriesBreakdownCard.tsx";
import { KpiGrid } from "./KpiGrid.tsx";
import { MonthsCard } from "./MonthsCard.tsx";
import { TopExpensesCard } from "./TopExpensesCard.tsx";
import { UnconvertedNotice } from "./UnconvertedNotice.tsx";
import { useDashboardData } from "./use-dashboard-data.ts";
import { fillMonths, monthKeys, PERIOD_MONTHS, type PeriodKey } from "./view.ts";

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

function Dashboard({ timezone }: { timezone: string }) {
  const { t } = useTranslation();
  const layout: ShellLayout = useLayout();
  const dialog = useTransactionDialog();
  const { currency } = useDisplayCurrency();

  const today = todayIn(timezone);
  const [period, setPeriod] = useState<PeriodKey>("m6");
  const [chosen, setChosen] = useState<string>();
  const [walletId, setWalletId] = useState("");

  const keys = monthKeys(today, PERIOD_MONTHS[period]);

  const selected = chosen && keys.includes(chosen) ? chosen : (keys.at(-1) ?? today.slice(0, 7));

  const {
    previous,
    selectedRange,
    previousRange,
    trends,
    walletTrends,
    summary,
    before,
    categories,
    wallets,
    largest,
  } = useDashboardData({
    keys,
    selected,
    today,
    walletId,
    currency,
    withLargest: layout !== "mobile",
  });

  const changePeriod = (next: PeriodKey) => {
    setPeriod(next);
    setChosen(undefined);
  };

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

  if (
    !trends.data ||
    !summary.data ||
    !categories.data ||
    !currency ||
    (walletId !== "" && !walletTrends.data)
  ) {
    return <Loading layout={layout} />;
  }

  const points = fillMonths(keys, trends.data.series);

  const display = trends.data.display_currency;
  const mobile = layout === "mobile";

  const moved = walletId && walletTrends.data ? fillMonths(keys, walletTrends.data.series) : points;

  const empty = moved.every((point) => Number(point.income) === 0 && Number(point.expenses) === 0);

  const walletList = (wallets.data ?? []).filter((wallet) => !wallet.archived);
  const wallet = walletList.find((item) => item.id === walletId);

  const header = (
    <AnalyticsHeader
      wallets={walletList}
      walletId={walletId}
      onWalletChange={setWalletId}
      period={period}
      onPeriodChange={changePeriod}
      currency={display}
      mobile={mobile}
    />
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

  const prev = before.data && before.data.from === previousRange.from ? before.data : undefined;

  const nameOf = (id: string | null) => {
    if (id === null) return t("analytics.uncategorized");

    const category = categories.data.find((candidate: Category) => candidate.id === id);

    return category ? categoryName(category, t) : t("analytics.unknownCategory");
  };

  const kpis = (
    <KpiGrid
      layout={layout}
      selected={selected}
      previous={previous}
      income={summary.data.total_income}
      expenses={summary.data.total_expenses}
      previousTotals={prev}
      days={daysInRange(selectedRange.from, selectedRange.to)}
      currency={display}
    />
  );

  const barsCard = (
    <MonthsCard
      points={points}
      selected={selected}
      onSelect={setChosen}
      currency={display}
      mobile={mobile}
    />
  );

  const categoriesCard = (
    <CategoriesBreakdownCard
      totals={summary.data.expense_categories}
      previousTotals={prev?.expense_categories}
      nameOf={nameOf}
      selected={selected}
      previous={previous}
      currency={display}
      mobile={mobile}
    />
  );

  const balanceCard = (
    <BalanceHistoryCard
      points={points}
      history={walletId ? walletTrends.data && moved : points}
      total={totalIn(wallet ? [wallet] : walletList, display)}
      currency={display}
      mobile={mobile}
    />
  );

  const notice = <UnconvertedNotice unconverted={summary.data.unconverted} />;

  if (mobile) {
    return (
      <div className="grid gap-3.5">
        {header}

        <PeriodChips period={period} onPeriodChange={changePeriod} />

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

        <TopExpensesCard
          expenses={largest.data?.expenses}
          categories={categories.data}
          currency={display}
          timezone={timezone}
        />
      </div>
    </div>
  );
}
