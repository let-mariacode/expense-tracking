import type { TFunction } from "i18next";
import type { AnalyticsSummary, Category, MerchantRule } from "@/api/schemas.ts";
import { AVATAR_STYLES, avatarStyle } from "@/features/transactions/view.ts";
import { compareAmounts } from "@/lib/money.ts";
import { categoryName } from "./category-names.ts";

/** The mockup's colours for the built-in categories, as indexes into the avatar palette. */
const SYSTEM_COLOUR: Record<string, number> = {
  groceries: 0,
  restaurants: 5,
  transport: 6,
  housing: 4,
  subscriptions: 7,
  health: 2,
  entertainment: 1,
};

/** Colour pair of a category: fixed for the mockup's ones, otherwise stable per name. */
export function categoryAvatar(category: Category, name: string): string {
  const index = category.slug ? SYSTEM_COLOUR[category.slug] : undefined;

  return index === undefined ? avatarStyle(category.id || name) : (AVATAR_STYLES[index] ?? "");
}

/** "Пр" for "Продукти": the first letter capital, the second small. */
export function categoryInitials(name: string): string {
  const [first = "", second = ""] = [...name.trim()];

  return first.toUpperCase() + second.toLowerCase();
}

export interface CategoryRowData {
  category: Category;
  name: string;
  avatar: string;
  initials: string;
  /** This month's total in the display currency; null when nothing was booked. */
  total: string | null;
  /** Transactions this month. */
  count: number;
  /** Share of the month's expenses (or income), as the API reports it. */
  percentage: string | null;
  rules: number;
}

/**
 * Every category with this month's figures: expense categories first, each group by
 * its total, largest first, and by name where totals are equal.
 */
export function categoryRows(
  categories: readonly Category[],
  summary: AnalyticsSummary | undefined,
  rules: readonly MerchantRule[],
  t: TFunction,
): CategoryRowData[] {
  const totals = new Map(
    [...(summary?.expense_categories ?? []), ...(summary?.income_categories ?? [])].map((entry) => [
      entry.category_id,
      entry,
    ]),
  );

  return categories
    .map((category) => {
      const name = categoryName(category, t);
      const entry = totals.get(category.id);

      return {
        category,
        name,
        avatar: categoryAvatar(category, name),
        initials: categoryInitials(name),
        total: entry?.total ?? null,
        count: entry?.count ?? 0,
        percentage: entry?.percentage ?? null,
        rules: rules.filter((rule) => rule.category_id === category.id).length,
      };
    })
    .toSorted((a, b) => {
      if (a.category.kind !== b.category.kind) return a.category.kind === "expense" ? -1 : 1;

      const byTotal = compareAmounts(b.total ?? "0", a.total ?? "0");

      return byTotal !== 0 ? byTotal : a.name.localeCompare(b.name);
    });
}
