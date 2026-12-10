import { categoryKindSchema, type TransactionFilters } from "@/api/schemas.ts";
import { endOfMonth, format, startOfMonth } from "date-fns";
import { startOfDay } from "@/lib/dates.ts";

/** Raw values of the filter controls; empty string means "not filtered". */
export interface FilterValues {
  search: string;
  walletId: string;
  categoryId: string;
  type: string;
  /** "flagged" shows online-store and unclear-merchant purchases only. */
  flag: string;
  /** Local days, "YYYY-MM-DD", both inclusive. */
  from: string;
  to: string;
}

/** The first to the last day of the month of `today`, as local "YYYY-MM-DD" days. */
export function monthRange(today: Date): { from: string; to: string } {
  return {
    from: format(startOfMonth(today), "yyyy-MM-dd"),
    to: format(endOfMonth(today), "yyyy-MM-dd"),
  };
}

/** What the page starts with, and what "reset" returns to: nothing but the current month. */
export function defaultFilters(today: Date): FilterValues {
  return { search: "", walletId: "", categoryId: "", type: "", flag: "", ...monthRange(today) };
}

export function toQuery(
  values: FilterValues,
  search: string,
  displayCurrency: string | undefined,
): TransactionFilters {
  const type = categoryKindSchema.safeParse(values.type);
  const from = values.from ? startOfDay(values.from) : undefined;
  // The API's "to" is exclusive; the chosen day is included.
  const to = values.to ? startOfDay(values.to, 1) : undefined;

  return {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(values.walletId ? { wallet_id: values.walletId } : {}),
    ...(values.categoryId ? { category_id: values.categoryId } : {}),
    ...(type.success ? { type: type.data } : {}),
    ...(values.flag === "flagged" ? { flag: "flagged" as const } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(displayCurrency ? { display_currency: displayCurrency } : {}),
  };
}

/** Whether anything differs from the defaults (the current month alone does not count). */
export function isFiltered(values: FilterValues, defaults: FilterValues): boolean {
  return (Object.keys(values) as (keyof FilterValues)[]).some(
    (key) => values[key] !== defaults[key],
  );
}
