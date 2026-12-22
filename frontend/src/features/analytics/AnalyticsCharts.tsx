import { useEffect, useRef } from "react";

import { useTranslation } from "react-i18next";

import { formatThousands } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";

import { shortMonth, type MonthPoint } from "./view.ts";

const DENSE_FROM = 12;

function tallest(points: readonly MonthPoint[]): number {
  return Math.max(
    1,
    ...points.flatMap((point) => [Number(point.income), Math.abs(Number(point.expenses))]),
  );
}

export function MonthBars(props: {
  points: readonly MonthPoint[];
  selected: string;
  onSelect(key: string): void;
  currency: string;
  compact: boolean;
}) {
  const { t, i18n } = useTranslation();

  const maxHeight = props.compact ? 140 : 200;

  const max = tallest(props.points);

  // More money refunded than spent: such a month is drawn below the line.
  const hasNegative = props.points.some((point) => Number(point.expenses) < 0);

  const count = props.points.length;
  const dense = count > DENSE_FROM;
  const column = props.compact ? 28 : 36;

  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = scroller.current;

    if (count > DENSE_FROM && element) element.scrollLeft = element.scrollWidth;
  }, [count]);

  const width = dense ? (props.compact ? "w-2" : "w-2.5") : props.compact ? "w-4" : "w-5.5";

  const radius = dense
    ? props.compact
      ? "rounded-t-3"
      : "rounded-t-4"
    : props.compact
      ? "rounded-t-4"
      : "rounded-t-5";

  const height = (value: number) => `${Math.round((Math.max(0, value) / max) * maxHeight)}px`;

  const bar = (value: string, tone: string) => (
    <span
      aria-hidden
      className={cn("block", width, radius, tone)}
      style={{ height: height(Number(value)) }}
    />
  );

  const label = (key: string) =>
    dense ? `${shortMonth(key, i18n.language)} ${key.slice(2, 4)}` : shortMonth(key, i18n.language);

  return (
    <div className="grid gap-2">
      <div ref={scroller} className={cn("min-w-0", dense && "overflow-x-auto pb-1")}>
        <div
          className="grid gap-2"
          {...(dense ? { style: { minWidth: `${props.points.length * column}px` } } : {})}
        >
          <fieldset
            aria-label={t("analytics.chart.aria")}
            className={cn(
              "m-0 flex min-w-0 items-end border-0 border-b border-border p-0",
              props.compact ? "h-35 gap-1.5" : "h-57.5 gap-2",
            )}
          >
            {props.points.map((point) => {
              const active = point.key === props.selected;

              return (
                <button
                  key={point.key}
                  type="button"
                  aria-pressed={active}
                  aria-label={label(point.key)}
                  onClick={() => props.onSelect(point.key)}
                  className={cn(
                    "flex flex-1 flex-col items-center justify-end outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring",
                    props.compact ? "gap-1.5" : "gap-2",
                    active ? "opacity-100" : "opacity-55",
                  )}
                >
                  <span className="flex items-end gap-0.75">
                    {bar(point.income, "bg-accent-from")}

                    {bar(point.expenses, "bg-indigo")}
                  </span>
                </button>
              );
            })}
          </fieldset>

          {hasNegative ? (
            <div
              className={cn("-mt-2 flex items-start", props.compact ? "gap-1.5" : "gap-2")}
              aria-hidden
            >
              {props.points.map((point) => (
                <span
                  key={point.key}
                  className={cn(
                    "flex flex-1 justify-center gap-0.75",
                    point.key === props.selected ? "opacity-100" : "opacity-55",
                  )}
                >
                  <span className={cn("block", width)} />

                  <span
                    data-testid={`below-zero-${point.key}`}
                    className={cn("block rounded-b-3 bg-indigo", width)}
                    style={{ height: height(-Number(point.expenses)) }}
                  />
                </span>
              ))}
            </div>
          ) : null}

          <div className={cn("flex", props.compact ? "gap-1.5" : "gap-2")} aria-hidden>
            {props.points.map((point) => (
              <span
                key={point.key}
                className={cn(
                  "min-w-0 flex-1 text-center font-bold whitespace-nowrap",
                  props.compact || dense ? "text-11" : "text-12",
                  point.key === props.selected ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {label(point.key)}
              </span>
            ))}
          </div>
        </div>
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

function chartSize(compact: boolean) {
  const width = compact ? 330 : 620;
  const height = compact ? 250 : 290;

  return { width, height, bottom: height - 38 };
}

export function niceStep(range: number, count: number): number {
  const raw = range / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const fraction = raw / power;

  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power;
}

export function niceTicks(min: number, max: number, count = 3): number[] {
  const step = niceStep(max - min || 1, count);
  const first = Math.floor(min / step);
  const last = Math.ceil(max / step);

  return Array.from({ length: last - first + 1 }, (_, index) => (first + index) * step);
}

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

export function BalanceChart(props: {
  months: readonly string[];
  balances: readonly string[];
  currency: string;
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

  const many = values.length > DENSE_FROM;
  const labelStride = Math.max(1, Math.ceil(values.length / (props.compact ? 6 : 10)));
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

      {values.map((value, index) =>
        many && index !== lastIndex ? null : (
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
        ),
      )}

      <text
        x={x(lastIndex)}
        y={y(values[lastIndex] ?? 0) - 14}
        textAnchor="middle"
        className="fill-foreground text-13 font-extrabold"
      >
        {formatThousands(props.balances[lastIndex] ?? "0", props.currency, i18n.language)}
      </text>

      {props.months.map((key, index) =>
        (lastIndex - index) % labelStride === 0 ? (
          <text
            key={key}
            x={x(index)}
            y={HEIGHT - 12}
            textAnchor="middle"
            className="fill-muted-foreground text-12"
          >
            {many
              ? `${shortMonth(key, i18n.language)} ${key.slice(2, 4)}`
              : shortMonth(key, i18n.language)}
          </text>
        ) : null,
      )}
    </svg>
  );
}
