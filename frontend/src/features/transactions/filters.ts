import { endOfMonth, format, startOfMonth } from "date-fns";

import { categoryKindSchema, type TransactionFilters } from "@/api/schemas.ts";
import { startOfDay } from "@/lib/dates.ts";

export interface FilterValues {
  search: string;
  walletId: string;
  categoryId: string;
  type: string;
  flag: string;
  from: string;
  to: string;
}

export function monthRange(today: Date): { from: string; to: string } {
  return {
    from: format(startOfMonth(today), "yyyy-MM-dd"),
    to: format(endOfMonth(today), "yyyy-MM-dd"),
  };
}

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
  const to = values.to ? startOfDay(values.to, 1) : undefined;

  return {
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(values.walletId ? { wallet_id: values.walletId } : {}),
    ...(values.categoryId ? { category_id: values.categoryId } : {}),
    ...(type.success ? { type: type.data } : {}),
    ...(values.flag === "flagged" ? { flag: "flagged" as const } : {}),
    ...(from ? { date_from: from } : {}),
    ...(to ? { date_to: to } : {}),
    ...(displayCurrency ? { display_currency: displayCurrency } : {}),
  };
}

export function isFiltered(values: FilterValues, defaults: FilterValues): boolean {
  return (Object.keys(values) as (keyof FilterValues)[]).some(
    (key) => values[key] !== defaults[key],
  );
}
