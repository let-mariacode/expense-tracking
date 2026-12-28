import { useTranslation } from "react-i18next";

import { formatThousands } from "@/lib/money.ts";
import { CARD } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { BalanceChart } from "./AnalyticsCharts.tsx";
import { balanceSeries, rangeChange, type MonthPoint } from "./view.ts";

export function BalanceHistoryCard(props: {
  points: MonthPoint[];
  history: MonthPoint[] | undefined;
  total: string | null;
  currency: string;
  mobile: boolean;
}) {
  const { t, i18n } = useTranslation();

  const { points, history, total, currency, mobile } = props;

  const balances = total === null || !history ? null : balanceSeries(total, history);

  const change = rangeChange(history ?? points);
  const negative = change.startsWith("-");

  const changeText = `${negative ? "" : "+"}${formatThousands(change, currency, i18n.language)}`;

  return (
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
          currency={currency}
          compact={mobile}
        />
      ) : (
        <p className="text-14 text-muted-foreground">{t("analytics.balance.unavailable")}</p>
      )}
    </section>
  );
}
