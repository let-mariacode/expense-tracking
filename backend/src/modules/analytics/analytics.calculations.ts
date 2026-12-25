import { getMinorUnits } from "../../shared/money/currencies.js";
import { Decimal, MONEY_ROUNDING } from "../../shared/money/decimal.js";

export interface ConvertedItem {
  localDay: string;
  categoryId: string | null;
  amount: string;
  refund?: boolean | undefined;
}

export interface CategoryTotal {
  categoryId: string | null;
  total: string;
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
  period: string;
  expenses: string;
  income: string;
  net: string;
}

export type TrendInterval = "day" | "month";

/**
 * Divides a refund between the parts of its split purchase, in proportion to them. Each share is
 * rounded down to the currency's minor units and the last part takes what is left.
 */
export function shareRefund<Part extends { amount: string }>(
  amount: string,
  parts: readonly Part[],
  currency: string,
): Part[] {
  const digits = getMinorUnits(currency);
  const refund = new Decimal(amount);

  const total = parts.reduce((sum, part) => sum.plus(new Decimal(part.amount)), new Decimal(0));

  let left = refund;

  return parts.map((part, index) => {
    const share =
      index === parts.length - 1
        ? left
        : refund
            .mul(new Decimal(part.amount))
            .div(total)
            .toDecimalPlaces(digits, Decimal.ROUND_DOWN);

    left = left.minus(share);

    return { ...part, amount: share.toFixed(digits) };
  });
}

const isExpense = (amount: Decimal) => amount.isNegative() && !amount.isZero();

const isIncome = (amount: Decimal) => amount.gt(0);

/**
 * Shares are of the categories that spent something. A refund of a purchase from another period
 * leaves its category at zero or below: such a category has no share, and takes none from others.
 */
function categoryTotals(
  totals: Map<string | null, { sum: Decimal; count: number }>,
  digits: number,
): CategoryTotal[] {
  const spent = [...totals.values()].reduce(
    (total, { sum }) => (sum.gt(0) ? total.plus(sum) : total),
    new Decimal(0),
  );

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
      percentage: sum.gt(0)
        ? sum.div(spent).mul(100).toDecimalPlaces(2, MONEY_ROUNDING).toFixed(2)
        : "0.00",
      count,
    }));
}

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
      expenseCategories: categoryTotals(byExpenseCategory, digits),
      incomeCategories: categoryTotals(byIncomeCategory, digits),
    };
  }

  return { add, result };
}

export function summarize(items: readonly ConvertedItem[], currency: string): SummaryResult {
  const summary = createSummary(currency);

  for (const item of items) summary.add(item);

  return summary.result();
}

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

export function trend(
  items: readonly ConvertedItem[],
  range: TrendRange,
  currency: string,
): TrendPoint[] {
  const series = createTrend(range, currency);

  for (const item of items) series.add(item);

  return series.result();
}
