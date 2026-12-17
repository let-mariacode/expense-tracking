import { getMinorUnits } from "../../shared/money/currencies.js";
import { Decimal, MONEY_ROUNDING } from "../../shared/money/decimal.js";

/** A transaction already converted to the display currency. `amount` is signed. */
export interface ConvertedItem {
  /** The transaction's day in the user's time zone, YYYY-MM-DD. */
  localDay: string;
  categoryId: string | null;
  amount: string;
  /**
   * Money back for a linked purchase: it reduces expenses (in the purchase's
   * category, `categoryId` being that category) instead of counting as income.
   */
  refund?: boolean | undefined;
}

export interface CategoryTotal {
  categoryId: string | null;
  total: string;
  /** Share of the total of its kind, rounded to 2 places; the shares may not add up to exactly 100. */
  percentage: string;
  count: number;
}

export interface SummaryResult {
  totalExpenses: string;
  totalIncome: string;
  net: string;
  expenseCount: number;
  incomeCount: number;
  expenseCategories: CategoryTotal[];
  incomeCategories: CategoryTotal[];
}

export interface TrendPoint {
  /** YYYY-MM-DD for days, YYYY-MM for months. */
  period: string;
  expenses: string;
  income: string;
  net: string;
}

export type TrendInterval = "day" | "month";

/**
 * Expenses and income are told apart by the sign of the amount (Q4): negative
 * is an expense, positive is income, zero is neither. Expenses are reported as
 * positive numbers. A refund is a positive amount, so it counts as income, unless
 * it is linked to its purchase: then it reduces expenses (see ConvertedItem.refund).
 */
const isExpense = (amount: Decimal) => amount.isNegative() && !amount.isZero();

const isIncome = (amount: Decimal) => amount.gt(0);

function categoryTotals(
  totals: Map<string | null, { sum: Decimal; count: number }>,
  grand: Decimal,
  digits: number,
): CategoryTotal[] {
  return [...totals.entries()]
    .map(([categoryId, { sum, count }]) => ({
      categoryId,
      sum,
      count,
    }))
    .toSorted(
      (a, b) => b.sum.comparedTo(a.sum) || (a.categoryId ?? "").localeCompare(b.categoryId ?? ""),
    )
    .map(({ categoryId, sum, count }) => ({
      categoryId,
      total: sum.toFixed(digits),
      percentage: grand.isZero()
        ? "0.00"
        : sum.div(grand).mul(100).toDecimalPlaces(2, MONEY_ROUNDING).toFixed(2),
      count,
    }));
}

/**
 * Sums already converted transactions one at a time, so a long list can be fed
 * in without blocking. Never adds amounts of different currencies: all are in
 * `currency`.
 */
export function createSummary(currency: string) {
  const digits = getMinorUnits(currency);

  let expenses = new Decimal(0);
  let income = new Decimal(0);
  let expenseCount = 0;
  let incomeCount = 0;

  const byExpenseCategory = new Map<string | null, { sum: Decimal; count: number }>();
  const byIncomeCategory = new Map<string | null, { sum: Decimal; count: number }>();

  function add(item: ConvertedItem): void {
    const amount = new Decimal(item.amount);

    if (item.refund && amount.gt(0)) {
      // A refund of a purchase: what was spent shrinks, the purchase count stays.
      expenses = expenses.minus(amount);

      const entry = byExpenseCategory.get(item.categoryId) ?? { sum: new Decimal(0), count: 0 };

      byExpenseCategory.set(item.categoryId, { sum: entry.sum.minus(amount), count: entry.count });
    } else if (isExpense(amount)) {
      const spent = amount.abs();

      expenses = expenses.plus(spent);
      expenseCount++;

      const entry = byExpenseCategory.get(item.categoryId) ?? { sum: new Decimal(0), count: 0 };

      byExpenseCategory.set(item.categoryId, {
        sum: entry.sum.plus(spent),
        count: entry.count + 1,
      });
    } else if (isIncome(amount)) {
      income = income.plus(amount);
      incomeCount++;

      const entry = byIncomeCategory.get(item.categoryId) ?? { sum: new Decimal(0), count: 0 };

      byIncomeCategory.set(item.categoryId, {
        sum: entry.sum.plus(amount),
        count: entry.count + 1,
      });
    }
  }

  function result(): SummaryResult {
    return {
      totalExpenses: expenses.toFixed(digits),
      totalIncome: income.toFixed(digits),
      net: income.minus(expenses).toFixed(digits),
      expenseCount,
      incomeCount,
      expenseCategories: categoryTotals(byExpenseCategory, expenses, digits),
      incomeCategories: categoryTotals(byIncomeCategory, income, digits),
    };
  }

  return { add, result };
}

/** The summary of a whole list at once. */
export function summarize(items: readonly ConvertedItem[], currency: string): SummaryResult {
  const summary = createSummary(currency);

  for (const item of items) summary.add(item);

  return summary.result();
}

/** The periods from `from` to `to` (YYYY-MM-DD, inclusive), so a quiet period still shows as zero. */
export function periodsBetween(from: string, to: string, interval: TrendInterval): string[] {
  const periods: string[] = [];

  if (interval === "month") {
    let year = Number(from.slice(0, 4));
    let month = Number(from.slice(5, 7));

    const lastYear = Number(to.slice(0, 4));
    const lastMonth = Number(to.slice(5, 7));

    while (year < lastYear || (year === lastYear && month <= lastMonth)) {
      periods.push(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`);

      month++;

      if (month > 12) {
        month = 1;
        year++;
      }
    }

    return periods;
  }

  const end = Date.parse(`${to}T00:00:00Z`);

  for (let time = Date.parse(`${from}T00:00:00Z`); time <= end; time += 86_400_000) {
    periods.push(new Date(time).toISOString().slice(0, 10));
  }

  return periods;
}

export const periodOf = (localDay: string, interval: TrendInterval) =>
  interval === "month" ? localDay.slice(0, 7) : localDay;

export interface TrendRange {
  from: string;
  to: string;
  interval: TrendInterval;
}

/** One point per period of the range, in order, each summed in the display currency. */
export function createTrend(range: TrendRange, currency: string) {
  const digits = getMinorUnits(currency);

  const sums = new Map(
    periodsBetween(range.from, range.to, range.interval).map((period) => [
      period,
      { expenses: new Decimal(0), income: new Decimal(0) },
    ]),
  );

  function add(item: ConvertedItem): void {
    const entry = sums.get(periodOf(item.localDay, range.interval));

    // A transaction outside the requested days is a query bug, not something to hide in a bucket.
    if (!entry) throw new Error(`Transaction day ${item.localDay} is outside the requested range`);

    const amount = new Decimal(item.amount);

    if (item.refund && amount.gt(0)) entry.expenses = entry.expenses.minus(amount);
    else if (isExpense(amount)) entry.expenses = entry.expenses.plus(amount.abs());
    else if (isIncome(amount)) entry.income = entry.income.plus(amount);
  }

  function result(): TrendPoint[] {
    return [...sums.entries()].map(([period, { expenses, income }]) => ({
      period,
      expenses: expenses.toFixed(digits),
      income: income.toFixed(digits),
      net: income.minus(expenses).toFixed(digits),
    }));
  }

  return { add, result };
}

/** The series of a whole list at once. */
export function trend(
  items: readonly ConvertedItem[],
  range: TrendRange,
  currency: string,
): TrendPoint[] {
  const series = createTrend(range, currency);

  for (const item of items) series.add(item);

  return series.result();
}
