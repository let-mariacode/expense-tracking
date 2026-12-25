import type { CategoryTotal, TrendPoint } from "@/api/schemas.ts";
import { addDays, startOfMonth } from "@/lib/dates.ts";
import {
  compareAmounts,
  percentChange,
  percentOf,
  subtractAmounts,
  sumAmounts,
} from "@/lib/money.ts";

export type PeriodKey = "m6" | "year" | "all";

export const PERIOD_MONTHS: Record<PeriodKey, number> = { m6: 6, year: 12, all: 60 };

export const PERIODS = ["m6", "year", "all"] as const;

export interface MonthPoint {
  key: string;
  income: string;
  expenses: string;
  net: string;
}

export function monthKeys(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) =>
    startOfMonth(today, index - count + 1).slice(0, 7),
  );
}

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

export function monthRange(key: string, today: string): { from: string; to: string } {
  const from = `${key}-01`;

  const end = addDays(startOfMonth(from, 1), -1);

  return { from, to: end > today ? today : end };
}

export function monthName(key: string): `m${string}` {
  return `m${key.slice(5, 7)}`;
}

export function shortMonth(key: string, locale: string): string {
  const name = new Date(`${key}-01T00:00:00Z`)
    .toLocaleDateString(locale, { month: "short", timeZone: "UTC" })
    .replaceAll(".", "");

  return name.charAt(0).toUpperCase() + name.slice(1, 3);
}

export function shortDay(iso: string, locale: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone });
}

export function balanceSeries(currentTotal: string, points: readonly MonthPoint[]): string[] {
  return points.map((_, index) =>
    subtractAmounts(currentTotal, sumAmounts(points.slice(index + 1).map((point) => point.net))),
  );
}

export function rangeChange(points: readonly MonthPoint[]): string {
  return sumAmounts(points.map((point) => point.net));
}

/**
 * The values the balance chart spans. A fifth of the balance at least, and 100 units: otherwise a
 * change of a few hryvnias would fill the chart and look like a crash.
 */
export function balanceRange(values: readonly number[]): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);

  const span = Math.max((high - low) * 1.3, Math.max(Math.abs(low), Math.abs(high)) * 0.2, 100);
  const bottom = (low + high) / 2 - span / 2;

  // A balance that never went below zero needs no axis below it.
  return low >= 0 && bottom < 0 ? [0, span] : [bottom, bottom + span];
}

export type Direction = "less" | "more" | "same";

export function movement(
  current: string,
  previous: string | undefined,
): { direction: Direction; percent: string } | null {
  if (previous === undefined) return null;

  const change = percentChange(current, previous);

  if (change === null) return null;

  const value = Number(change);

  if (value === -100 && !/^-?0+(\.0+)?$/.test(current.trim())) {
    return { direction: "less", percent: "99" };
  }

  return value === 0
    ? { direction: "same", percent: "0" }
    : { direction: value < 0 ? "less" : "more", percent: String(Math.abs(value)) };
}

export function savingsRate(income: string, expenses: string): string | null {
  return percentOf(subtractAmounts(income, expenses), income);
}

export interface CategoryShare {
  key: string;
  name: string;
  total: string;
  percent: string;
  swatch: string;
}

export const SWATCHES = ["bg-accent-from", "bg-indigo", "bg-avatar-7", "bg-avatar-8"] as const;

const OTHER_SWATCH = "bg-muted-soft";

/**
 * What refunds of purchases from other periods took back: the categories they left below zero.
 * Null when there is none.
 */
export function unmatchedRefunds(totals: readonly CategoryTotal[]): string | null {
  const below = totals.filter((entry) => compareAmounts(entry.total, "0") < 0);

  return below.length === 0 ? null : sumAmounts(below.map((entry) => entry.total));
}

const spentOnly = (totals: readonly CategoryTotal[]) =>
  totals.filter((entry) => compareAmounts(entry.total, "0") > 0);

/** Shares of the categories that spent something; see `unmatchedRefunds` for the others. */
export function categoryShares(
  totals: readonly CategoryTotal[],
  nameOf: (id: string | null) => string,
  otherName: string,
): CategoryShare[] {
  const sorted = spentOnly(totals).toSorted((a, b) => compareAmounts(b.total, a.total));

  const spent = sumAmounts(sorted.map((entry) => entry.total));

  const top = sorted.slice(0, SWATCHES.length).map((entry, index) => ({
    key: entry.category_id ?? "none",
    name: nameOf(entry.category_id),
    total: entry.total,
    percent: percentOf(entry.total, spent) ?? "0",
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
      percent: percentOf(total, spent) ?? "0",
      swatch: OTHER_SWATCH,
    },
  ];
}

export function categoryChanges(
  current: readonly CategoryTotal[],
  previous: readonly CategoryTotal[],
): { id: string | null; direction: Direction; percent: string }[] {
  return spentOnly(current)
    .toSorted((a, b) => compareAmounts(b.total, a.total))
    .slice(0, 3)
    .flatMap((entry) => {
      const before = previous.find((item) => item.category_id === entry.category_id);
      const result = movement(entry.total, before?.total);

      return result ? [{ id: entry.category_id, ...result }] : [];
    });
}
