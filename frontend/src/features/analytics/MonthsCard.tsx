import { useTranslation } from "react-i18next";

import { formatThousands } from "@/lib/money.ts";
import { CARD } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { MonthBars } from "./AnalyticsCharts.tsx";
import { savingsRate, shortMonth, type MonthPoint } from "./view.ts";

function Legend({ short }: { short: boolean }) {
  const { t } = useTranslation();

  return (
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
}

function Readout({ point, currency }: { point: MonthPoint; currency: string }) {
  const { t, i18n } = useTranslation();

  const locale = i18n.language;
  const rate = savingsRate(point.income, point.expenses);

  return (
    <p
      className="rounded-14 bg-field px-4 py-3 text-14 tabular-nums text-chip-foreground"
      aria-live="polite"
    >
      <b className="text-selected-foreground">{shortMonth(point.key, locale)}:</b>{" "}
      {t("analytics.chart.readout", {
        income: formatThousands(point.income, currency, locale),
        expenses: formatThousands(point.expenses, currency, locale),
        saved: rate === null ? "—" : `${rate.replace("-", "−")}%`,
      })}
    </p>
  );
}

export function MonthsCard(props: {
  points: MonthPoint[];
  selected: string;
  onSelect(key: string): void;
  currency: string;
  mobile: boolean;
}) {
  const { t } = useTranslation();

  const { points, selected, mobile } = props;

  const point = points.find((item) => item.key === selected) ?? points[points.length - 1];

  return (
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

        <Legend short={mobile} />
      </div>

      {!mobile && point ? <Readout point={point} currency={props.currency} /> : null}

      <MonthBars
        points={points}
        selected={selected}
        onSelect={props.onSelect}
        currency={props.currency}
        compact={mobile}
      />
    </section>
  );
}
