import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils.ts";
import { formatThousands } from "@/lib/money.ts";
import { shortMonth, type MonthPoint } from "./view.ts";

/** The tallest value among the months, as a number for geometry only (never for money). */
function tallest(points: readonly MonthPoint[]): number {
  return Math.max(1, ...points.flatMap((point) => [Number(point.income), Number(point.expenses)]));
}

/**
 * Income and expenses as paired bars, a column per month: a button that selects the month.
 * Heights are geometry only (the largest value is `maxHeight` px); the exact amounts are in the
 * readout above and in the table for screen readers.
 */
export function MonthBars(props: {
  points: readonly MonthPoint[];
  selected: string;
  onSelect(key: string): void;
  currency: string;
  /** Desktop and tablet: 22px bars, 200px; mobile: 16px bars, 140px. */
  compact: boolean;
}) {
  const { t, i18n } = useTranslation();
  const maxHeight = props.compact ? 140 : 200;
  const max = tallest(props.points);

  const bar = (value: string, tone: string) => (
    <span
      aria-hidden
      className={cn("block", props.compact ? "w-4 rounded-t-4" : "w-5.5 rounded-t-5", tone)}
      style={{ height: `${Math.round((Number(value) / max) * maxHeight)}px` }}
    />
  );

  return (
    <div className="grid gap-2">
      <fieldset
        aria-label={t("analytics.chart.aria")}
        className={cn(
          "m-0 flex min-w-0 items-end border-0 border-b border-border p-0",
          props.compact ? "h-35 gap-1.5" : "h-57.5 gap-2",
        )}
      >
        {props.points.map((point) => {
          const active = point.key === props.selected;
          const label = shortMonth(point.key, i18n.language);

          return (
            <button
              key={point.key}
              type="button"
              aria-pressed={active}
              aria-label={`${label}`}
              onClick={() => props.onSelect(point.key)}
              className={cn(
                "flex flex-1 flex-col items-center justify-end outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
                props.compact ? "gap-1.5" : "gap-2",
                active ? "opacity-100" : "opacity-55",
              )}
            >
              <span className={cn("flex items-end", props.compact ? "gap-0.75" : "gap-0.75")}>
                {bar(point.income, "bg-accent-from")}

                {bar(point.expenses, "bg-indigo")}
              </span>
            </button>
          );
        })}
      </fieldset>

      <div className={cn("flex", props.compact ? "gap-1.5" : "gap-2")} aria-hidden>
        {props.points.map((point) => (
          <span
            key={point.key}
            className={cn(
              "flex-1 text-center font-bold",
              props.compact ? "text-11" : "text-12",
              point.key === props.selected ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {shortMonth(point.key, i18n.language)}
          </span>
        ))}
      </div>

      <table className="sr-only">
        <caption>{t("analytics.chart.title")}</caption>

        <thead>
          <tr>
            <th scope="col">{t("analytics.monthPick")}</th>
            <th scope="col">{t("analytics.chart.income")}</th>
            <th scope="col">{t("analytics.chart.expenses")}</th>
          </tr>
        </thead>

        <tbody>
          {props.points.map((point) => (
            <tr key={point.key}>
              <th scope="row">{shortMonth(point.key, i18n.language)}</th>
              <td>{formatThousands(point.income, props.currency, i18n.language)}</td>
              <td>{formatThousands(point.expenses, props.currency, i18n.language)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LEFT = 44;
const RIGHT = 20;
const TOP = 36;

/** The drawing's size in SVG units: the compact one matches a phone's width, so text stays readable. */
function chartSize(compact: boolean) {
  const width = compact ? 330 : 620;
  const height = compact ? 250 : 290;

  return { width, height, bottom: height - 38 };
}

/** A step of 1, 2 or 5 times a power of ten that fits `count` intervals into `range`. */
export function niceStep(range: number, count: number): number {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;

  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
}

/** Round gridline values (multiples of a nice step) that cover `min` to `max`. */
export function niceTicks(min: number, max: number, count = 3): number[] {
  const step = niceStep(max - min || 1, count);
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);

  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

/** "140" or "140k": the gridline labels. Steps under 1 000 are shown in whole units (or decimals for tiny steps). */
export function axisLabel(value: number, ukrainian: boolean, step: number): string {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);

  if (step < 1000) {
    const decimals = step < 1 ? Math.min(4, Math.ceil(-Math.log10(step))) : 0;

    return `${sign}${Number(abs.toFixed(decimals))}`;
  }

  const thousands = Number((abs / 1000).toFixed(1));

  return `${sign}${thousands}${ukrainian ? "" : "k"}`;
}

/**
 * The balance at the end of each month as an area and line chart, drawn as plain SVG
 * (620 x 290 units): 4 gridlines with labels, the area fading from teal, a ringed point per
 * month and a filled last point with its value above. Heights are geometry only.
 */
export function BalanceChart(props: {
  months: readonly string[];
  balances: readonly string[];
  currency: string;
  /** Mobile: a shorter picture of the same chart. */
  compact?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const ukrainian = i18n.language.startsWith("uk");
  const values = props.balances.map(Number);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * 0.15 || Math.abs(high) * 0.1 || 1;
  const gridlines = niceTicks(low - pad, high + pad);
  const labelStep = (gridlines[1] ?? 1) - (gridlines[0] ?? 0);
  const min = gridlines[0] ?? low - pad;
  const max = gridlines.at(-1) ?? high + pad;
  const { width: WIDTH, height: HEIGHT, bottom: BOTTOM } = chartSize(props.compact ?? false);
  const step = (WIDTH - LEFT - RIGHT) / Math.max(1, values.length);

  const x = (index: number) => LEFT + step * (index + 0.5);
  const y = (value: number) => BOTTOM - ((value - min) / (max - min)) * (BOTTOM - TOP);

  const line = values.map((value, index) => `${index === 0 ? "M" : "L"}${x(index)} ${y(value)}`);
  const lastIndex = values.length - 1;
  const area = `${line.join(" ")} L${x(lastIndex)} ${BOTTOM} L${x(0)} ${BOTTOM} Z`;

  const description = props.months
    .map(
      (key, index) =>
        `${shortMonth(key, i18n.language)} ${formatThousands(
          props.balances[index] ?? "0",
          props.currency,
          i18n.language,
        )}`,
    )
    .join(", ");

  return (
    <svg
      role="img"
      aria-label={t("analytics.balance.aria", { values: description })}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-auto w-full"
    >
      <defs>
        <linearGradient id="balance-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" style={{ stopColor: "var(--accent-from)" }} stopOpacity="0.3" />
          <stop offset="100%" style={{ stopColor: "var(--accent-from)" }} stopOpacity="0" />
        </linearGradient>
      </defs>

      {gridlines.map((value) => (
        <g key={value}>
          <line
            x1={LEFT}
            x2={WIDTH - RIGHT}
            y1={y(value)}
            y2={y(value)}
            className="stroke-sidebar-border"
            strokeWidth="1"
          />

          <text x={LEFT - 8} y={y(value) + 4} textAnchor="end" className="fill-muted-soft text-11">
            {axisLabel(value, ukrainian, labelStep)}
          </text>
        </g>
      ))}

      <path d={area} fill="url(#balance-area)" />

      <path
        d={line.join(" ")}
        fill="none"
        className="stroke-accent-from"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {values.map((value, index) => (
        <circle
          key={props.months[index]}
          cx={x(index)}
          cy={y(value)}
          r={index === lastIndex ? 5.5 : 4.5}
          className={cn(
            "stroke-accent-from",
            index === lastIndex ? "fill-accent-from" : "fill-card",
          )}
          strokeWidth="2.5"
        />
      ))}

      <text
        x={x(lastIndex)}
        y={y(values[lastIndex] ?? 0) - 14}
        textAnchor="middle"
        className="fill-foreground text-13 font-extrabold"
      >
        {formatThousands(props.balances[lastIndex] ?? "0", props.currency, i18n.language)}
      </text>

      {props.months.map((key, index) => (
        <text
          key={key}
          x={x(index)}
          y={HEIGHT - 12}
          textAnchor="middle"
          className="fill-muted-foreground text-12"
        >
          {shortMonth(key, i18n.language)}
        </text>
      ))}
    </svg>
  );
}
