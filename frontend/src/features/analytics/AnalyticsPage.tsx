import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AnalyticsParams, AnalyticsSummary, TrendInterval } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { daysInRange, todayIn } from "@/lib/dates.ts";
import { formatMoney } from "@/lib/money.ts";
import { CategoryBreakdown } from "./CategoryBreakdown.tsx";
import { analyticsSummaryQueryOptions, analyticsTrendsQueryOptions } from "./queries.ts";
import {
  allowedInterval,
  MAX_DAILY_RANGE_DAYS,
  presetRange,
  PRESETS,
  rangeProblem,
  type DayRange,
  type Preset,
} from "./ranges.ts";
import { TrendChart } from "./TrendChart.tsx";

export function AnalyticsPage() {
  const api = useApi();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));

  if (me.isError) {
    return (
      <ErrorNotice
        message="analytics.loadError"
        detail={errorMessageKey(me.error)}
        onRetry={() => void me.refetch()}
      />
    );
  }

  if (!me.data) {
    return (
      <output className="block text-sm text-muted-foreground">{t("analytics.loading")}</output>
    );
  }

  // Keyed by the zone: changing it in the profile starts the page over with that zone's "today".
  return <Dashboard key={me.data.timezone} timezone={me.data.timezone} />;
}

function Dashboard({ timezone }: { timezone: string }) {
  const api = useApi();
  const { t } = useTranslation();
  const { currency } = useDisplayCurrency();

  const today = todayIn(timezone);

  const [preset, setPreset] = useState<Preset | "custom">("thisMonth");
  const [range, setRange] = useState<DayRange>(() => presetRange("thisMonth", today));
  const [wantedInterval, setWantedInterval] = useState<TrendInterval>("day");
  // Transfers between one's own wallets are neither spending nor income.
  const [excludeTransfers, setExcludeTransfers] = useState(true);

  const problem = rangeProblem(range);
  const interval = allowedInterval(range, wantedInterval);

  const params: AnalyticsParams | null =
    problem === null && currency
      ? {
          from: range.from,
          to: range.to,
          display_currency: currency,
          exclude_transfers: excludeTransfers,
        }
      : null;

  const categories = useQuery(categoriesQueryOptions(api));

  // The queries only run for a valid range; the placeholder keeps the old numbers on screen while new ones load.
  const summary = useQuery({
    ...analyticsSummaryQueryOptions(api, params ?? { ...EMPTY_PARAMS }),
    enabled: params !== null,
    placeholderData: (previous) => previous,
  });

  const trends = useQuery({
    ...analyticsTrendsQueryOptions(api, params ?? { ...EMPTY_PARAMS }, interval),
    enabled: params !== null,
    placeholderData: (previous) => previous,
  });

  function choosePreset(next: Preset) {
    setPreset(next);
    setRange(presetRange(next, today));
    setWantedInterval(next === "thisYear" ? "month" : "day");
  }

  function editRange(change: Partial<DayRange>) {
    setPreset("custom");
    setRange({ ...range, ...change });
  }

  const failed = [summary, trends, categories].find((result) => result.isError);

  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{t("analytics.title")}</h1>

      <Card>
        <CardContent className="grid gap-4">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">{t("analytics.presets")}</legend>
            {PRESETS.map((item) => (
              <Button
                key={item}
                type="button"
                size="sm"
                variant={preset === item ? "default" : "outline"}
                aria-pressed={preset === item}
                onClick={() => choosePreset(item)}
              >
                {t(`analytics.ranges.${item}`)}
              </Button>
            ))}
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field id="analytics-from" label={t("analytics.from")}>
              <Input
                id="analytics-from"
                type="date"
                value={range.from}
                onChange={(event) => editRange({ from: event.target.value })}
              />
            </Field>

            <Field id="analytics-to" label={t("analytics.to")}>
              <Input
                id="analytics-to"
                type="date"
                value={range.to}
                onChange={(event) => editRange({ to: event.target.value })}
              />
            </Field>

            <Field
              id="analytics-interval"
              label={t("analytics.interval")}
              {...(interval !== wantedInterval
                ? { hint: t("analytics.dailyLimit", { days: MAX_DAILY_RANGE_DAYS }) }
                : {})}
            >
              <NativeSelect
                id="analytics-interval"
                className="w-full"
                value={interval}
                onChange={(event) => setWantedInterval(event.target.value as TrendInterval)}
              >
                <NativeSelectOption
                  value="day"
                  disabled={daysInRange(range.from, range.to) > MAX_DAILY_RANGE_DAYS}
                >
                  {t("analytics.intervals.day")}
                </NativeSelectOption>
                <NativeSelectOption value="month">
                  {t("analytics.intervals.month")}
                </NativeSelectOption>
              </NativeSelect>
            </Field>

            <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={excludeTransfers}
                onChange={(event) => setExcludeTransfers(event.target.checked)}
              />
              {t("analytics.excludeTransfers")}
            </label>
          </div>

          <p className="text-xs text-muted-foreground">
            {t("analytics.timezoneNote", { timezone })}
          </p>

          {problem ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`analytics.problems.${problem}`)}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {failed ? (
        <ErrorNotice
          message="analytics.loadError"
          detail={errorMessageKey(failed.error)}
          onRetry={() => {
            void summary.refetch();
            void trends.refetch();
            void categories.refetch();
          }}
        />
      ) : null}

      {params && !failed && (summary.isPending || trends.isPending || categories.isPending) ? (
        <output className="block text-sm text-muted-foreground">{t("analytics.loading")}</output>
      ) : null}

      {summary.data ? <Totals summary={summary.data} /> : null}

      {summary.data && summary.data.unconverted.count > 0 ? (
        <Unconverted unconverted={summary.data.unconverted} />
      ) : null}

      {summary.data && categories.data ? (
        summary.data.expense_count + summary.data.income_count === 0 ? (
          <p className="text-muted-foreground">{t("analytics.empty")}</p>
        ) : (
          <>
            {trends.data ? (
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>{t("analytics.trend")}</h2>
                  </CardTitle>
                </CardHeader>

                <CardContent>
                  <TrendChart
                    series={trends.data.series}
                    interval={trends.data.interval}
                    currency={trends.data.display_currency}
                  />
                </CardContent>
              </Card>
            ) : null}

            <div className="grid gap-6 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>{t("analytics.expensesByCategory")}</h2>
                  </CardTitle>
                </CardHeader>

                <CardContent>
                  {summary.data.expense_categories.length === 0 ? (
                    <p className="text-muted-foreground">{t("analytics.noExpenses")}</p>
                  ) : (
                    <CategoryBreakdown
                      totals={summary.data.expense_categories}
                      categories={categories.data}
                      currency={summary.data.display_currency}
                      tone="expense"
                    />
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>
                    <h2>{t("analytics.incomeByCategory")}</h2>
                  </CardTitle>
                </CardHeader>

                <CardContent>
                  {summary.data.income_categories.length === 0 ? (
                    <p className="text-muted-foreground">{t("analytics.noIncome")}</p>
                  ) : (
                    <CategoryBreakdown
                      totals={summary.data.income_categories}
                      categories={categories.data}
                      currency={summary.data.display_currency}
                      tone="income"
                    />
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )
      ) : null}
    </div>
  );
}

/** Never sent: the queries are disabled until the range and the currency are valid. */
const EMPTY_PARAMS: AnalyticsParams = {
  from: "1970-01-01",
  to: "1970-01-01",
  display_currency: "UAH",
  exclude_transfers: false,
};

function Totals({ summary }: { summary: AnalyticsSummary }) {
  const { t, i18n } = useTranslation();

  const money = (amount: string, signDisplay: "auto" | "exceptZero" = "auto") =>
    formatMoney(amount, summary.display_currency, { locale: i18n.language, signDisplay });

  return (
    <dl className="grid gap-4 sm:grid-cols-3">
      {[
        { label: t("analytics.expenses"), value: money(summary.total_expenses) },
        { label: t("analytics.income"), value: money(summary.total_income) },
        { label: t("analytics.net"), value: money(summary.net, "exceptZero") },
      ].map((item) => (
        <Card key={item.label} size="sm">
          <CardContent>
            <dt className="text-muted-foreground">{item.label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{item.value}</dd>
          </CardContent>
        </Card>
      ))}
    </dl>
  );
}

/** Transactions with no NBU rate for their day are in none of the numbers: say so, never guess. */
function Unconverted({ unconverted }: { unconverted: AnalyticsSummary["unconverted"] }) {
  const { t } = useTranslation();

  return (
    <output className="block rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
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
  );
}
