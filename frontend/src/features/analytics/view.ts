import type { CategoryTotal, Transaction, TrendPoint } from "@/api/schemas.ts";
import { addDays, startOfMonth } from "@/lib/dates.ts";
import {
  compareAmounts,
  percentChange,
  percentOf,
  subtractAmounts,
  sumAmounts,
} from "@/lib/money.ts";

export type PeriodKey = "m6" | "year" | "all";

/** Months shown for each period; "all" is the longest range the API accepts (5 years). */
export const PERIOD_MONTHS: Record<PeriodKey, number> = { m6: 6, year: 12, all: 60 };

export const PERIODS = ["m6", "year", "all"] as const;

/** A month of the bar chart: "YYYY-MM" and its totals in the display currency. */
export interface MonthPoint {
  key: string;
  income: string;
  expenses: string;
  net: string;
}

/** The `count` months ending with the month of `today`, oldest first. */
export function monthKeys(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    startOfMonth(today, index - count + 1).slice(0, 7),
  );
}

/** One point per month key; a month the API has no row for is zero. */
export function fillMonths(keys: readonly string[], series: readonly TrendPoint[]): MonthPoint[] {
  return keys.map((key) => {
    const found = series.find((point) => point.period === key);

    return {
      key,
      income: found?.income ?? "0",
      expenses: found?.expenses ?? "0",
      net: found?.net ?? "0",
    };
  });
}

export function previousMonth(key: string): string {
  return startOfMonth(`${key}-01`, -1).slice(0, 7);
}

/** First and last day of a month; the last day is today for the current month. */
export function monthRange(key: string, today: string): { from: string; to: string } {
  const from = `${key}-01`;
  const end = addDays(startOfMonth(from, 1), -1);

  return { from, to: end > today ? today : end };
}

/** "m12" for "2026-12": the key of the month-name translations. */
export function monthName(key: string): `m${string}` {
  return `m${key.slice(5, 7)}`;
}

/** Short month name with a capital: "Гру", "Dec". */
export function shortMonth(key: string, locale: string): string {
  const name = new Date(`${key}-01T00:00:00Z`)
    .toLocaleDateString(locale, { month: "short", timeZone: "UTC" })
    .replaceAll(".", "");

  return name.charAt(0).toUpperCase() + name.slice(1, 3);
}

/** "7 груд." for a transaction's day. */
export function shortDay(iso: string, locale: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone });
}

/**
 * Balance at the end of each month, from the total balance now: there is no balance history,
 * so each earlier month is "now minus the net of every month after it".
 */
export function balanceSeries(currentTotal: string, points: readonly MonthPoint[]): string[] {
  return points.map((_, index) =>
    subtractAmounts(currentTotal, sumAmounts(points.slice(index + 1).map((point) => point.net))),
  );
}

/** Change of the balance over the whole visible range: the net of all its months. */
export function rangeChange(points: readonly MonthPoint[]): string {
  return sumAmounts(points.map((point) => point.net));
}

export type Direction = "less" | "more" | "same";

/** How a total moved against the month before, in whole percent; null when there is nothing to compare. */
export function movement(
  current: string,
  previous: string | undefined,
): { direction: Direction; percent: string } | null {
  if (previous === undefined) return null;

  const change = percentChange(current, previous);

  if (change === null) return null;

  const value = Number(change);

  // A drop that rounds to 100% while something is still left would read as "everything is gone".
  if (value === -100 && !/^-?0+(\.0+)?$/.test(current.trim())) {
    return { direction: "less", percent: "99" };
  }

  return value === 0
    ? { direction: "same", percent: "0" }
    : { direction: value < 0 ? "less" : "more", percent: String(Math.abs(value)) };
}

/** Savings rate: what was not spent, as a whole percent of income; null without income. */
export function savingsRate(income: string, expenses: string): string | null {
  return percentOf(subtractAmounts(income, expenses), income);
}

export interface CategoryShare {
  key: string;
  name: string;
  total: string;
  percent: string;
  /** Tailwind background class of its swatch and bar segment. */
  swatch: string;
}

/** Swatches of the top categories, in order, and the grey of "Other". */
export const SWATCHES = ["bg-accent-from", "bg-indigo", "bg-avatar-7", "bg-avatar-8"] as const;

const OTHER_SWATCH = "bg-muted-soft";

/** The four largest categories and everything else as one "Other" row. */
export function categoryShares(
  totals: readonly CategoryTotal[],
  totalExpenses: string,
  nameOf: (id: string | null) => string,
  otherName: string,
): CategoryShare[] {
  const sorted = totals.toSorted((a, b) => compareAmounts(b.total, a.total));

  const top = sorted.slice(0, SWATCHES.length).map((entry, index) => ({
    key: entry.category_id ?? "none",
    name: nameOf(entry.category_id),
    total: entry.total,
    percent: percentOf(entry.total, totalExpenses) ?? "0",
    swatch: SWATCHES[index] ?? OTHER_SWATCH,
  }));

  const rest = sorted.slice(SWATCHES.length);

  if (rest.length === 0) return top;

  const total = sumAmounts(rest.map((entry) => entry.total));

  return [
    ...top,
    {
      key: "other",
      name: otherName,
      total,
      percent: percentOf(total, totalExpenses) ?? "0",
      swatch: OTHER_SWATCH,
    },
  ];
}

/** The three largest categories against the same categories the month before. */
export function categoryChanges(
  current: readonly CategoryTotal[],
  previous: readonly CategoryTotal[],
): { id: string | null; direction: Direction; percent: string }[] {
  return current
    .toSorted((a, b) => compareAmounts(b.total, a.total))
    .slice(0, 3)
    .flatMap((entry) => {
      const before = previous.find((item) => item.category_id === entry.category_id);
      const result = movement(entry.total, before?.total);

      return result ? [{ id: entry.category_id, ...result }] : [];
    });
}

export interface TopExpense {
  transaction: Transaction;
  /** The amount in the display currency, without its minus. */
  amount: string;
}

/**
 * The largest expenses in the display currency: converted amounts (or the charged amount when
 * it already is in that currency). Transfers are not expenses, and a row with no rate is left out.
 */
export function topExpenses(
  rows: readonly Transaction[],
  currency: string,
  limit: number,
): TopExpense[] {
  const entries = rows.flatMap((transaction) => {
    if (transaction.transfer_transaction_id !== null) return [];

    const conversion = transaction.converted;

    const amount =
      conversion?.status === "ok" && conversion.currency === currency
        ? conversion.amount
        : transaction.settlement_currency === currency
          ? transaction.settlement_amount
          : null;

    return amount !== null && amount.startsWith("-")
      ? [{ transaction, amount: amount.slice(1) }]
      : [];
  });

  return entries.toSorted((a, b) => compareAmounts(b.amount, a.amount)).slice(0, limit);
}
