import type { TFunction } from "i18next";
import type { Category } from "@/api/schemas.ts";

/** A user category's own name, or the translation of a system category's slug. */
export function categoryName(category: Category, t: TFunction): string {
  if (category.name !== null) return category.name;

  const slug = category.slug ?? "";

  return t(`categories.system.${slug}` as "categories.system.groceries", { defaultValue: slug });
}
