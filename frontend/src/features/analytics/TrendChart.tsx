import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { TrendInterval, TrendPoint } from "@/api/schemas.ts";
import { formatMoney } from "@/lib/money.ts";

/** "2026-12-05" or "2026-12" in the user's language, without moving it to another time zone. */
function periodLabel(period: string, interval: TrendInterval, locale: string): string {
  const date = new Date(`${period}${interval === "month" ? "-01" : ""}T00:00:00Z`);

  return date.toLocaleDateString(
    locale,
    interval === "month"
      ? { month: "short", year: "numeric", timeZone: "UTC" }
      : { day: "numeric", month: "short", timeZone: "UTC" },
  );
}

/**
 * Expenses and income per period as paired bars (Recharts). Bar heights are
 * geometry only; the exact amounts are in the tooltip and in the table below
 * the chart, so nothing depends on reading the bars or their colours.
 */
export function TrendChart(props: {
  series: readonly TrendPoint[];
  interval: TrendInterval;
  currency: string;
}) {
  const { t, i18n } = useTranslation();
  const { series, interval, currency } = props;

  const money = (amount: string) => formatMoney(amount, currency, { locale: i18n.language });

  const label = (point: TrendPoint) => periodLabel(point.period, interval, i18n.language);

  // Chart geometry only: the exact amounts stay decimal strings in the tooltip and the table.
  const plotted = series.map((point) => ({
    label: label(point),
    expenses: Number(point.expenses),
    income: Number(point.income),
    point,
  }));

  return (
    <figure aria-label={t("analytics.trendLabel", { count: series.length })} className="grid gap-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block size-3 rounded-sm bg-rose-600" />
          {t("analytics.expenses")}
        </span>

        <span className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block size-3 rounded-sm bg-emerald-600" />
          {t("analytics.income")}
        </span>
      </div>

      <div aria-hidden className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={plotted} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />

            <XAxis dataKey="label" tickLine={false} minTickGap={24} fontSize={12} />

            <YAxis
              width={56}
              tickLine={false}
              axisLine={false}
              fontSize={12}
              tickFormatter={(value: number) =>
                new Intl.NumberFormat(i18n.language, { notation: "compact" }).format(value)
              }
            />

            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              content={<PointTooltip formatPeriod={label} formatAmount={money} />}
            />

            <Bar
              dataKey="expenses"
              fill="#e11d48"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Bar dataKey="income" fill="#059669" radius={[3, 3, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">
          {t("analytics.showTable")}
        </summary>

        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full text-left tabular-nums">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 pr-4 font-normal">{t("analytics.period")}</th>
                <th className="py-1 pr-4 text-right font-normal">{t("analytics.expenses")}</th>
                <th className="py-1 pr-4 text-right font-normal">{t("analytics.income")}</th>
                <th className="py-1 text-right font-normal">{t("analytics.net")}</th>
              </tr>
            </thead>

            <tbody>
              {series.map((point) => (
                <tr key={point.period} className="border-t">
                  <th scope="row" className="py-1 pr-4 font-normal">
                    {label(point)}
                  </th>
                  <td className="py-1 pr-4 text-right">{money(point.expenses)}</td>
                  <td className="py-1 pr-4 text-right">{money(point.income)}</td>
                  <td className="py-1 text-right">
                    {formatMoney(point.net, currency, {
                      locale: i18n.language,
                      signDisplay: "exceptZero",
                    })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Recharts adds `active` and `payload` to the element it is given as `content`. */
function PointTooltip(props: {
  // Not called `label`: Recharts passes its own `label` prop to the tooltip element.
  formatPeriod(point: TrendPoint): string;
  formatAmount(amount: string): string;
  active?: boolean;
  payload?: readonly { payload?: { point?: TrendPoint } }[];
}) {
  const { t } = useTranslation();
  const point = props.active ? props.payload?.[0]?.payload?.point : undefined;

  if (!point) return null;

  return (
    <div className="rounded-lg border bg-background p-2 text-xs shadow-md">
      <p className="font-medium">{props.formatPeriod(point)}</p>
      <p className="tabular-nums">
        {t("analytics.expenses")}: {props.formatAmount(point.expenses)}
      </p>
      <p className="tabular-nums">
        {t("analytics.income")}: {props.formatAmount(point.income)}
      </p>
    </div>
  );
}
