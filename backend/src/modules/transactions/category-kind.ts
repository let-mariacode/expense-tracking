import type { CategoryRow } from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import type { CategoryKind } from "../categorization/apply.js";

/**
 * Money out takes an expense category and money in an income one. A linked refund is money in
 * that gives an expense back, so it may take either.
 */
export function assertCategoryFits(
  category: Pick<CategoryRow, "kind">,
  direction: CategoryKind,
  isRefund: boolean,
): void {
  if (category.kind === direction || (isRefund && direction === "income")) return;

  throw new AppError(
    400,
    "category_kind_mismatch",
    direction === "expense"
      ? "Money out needs an expense category"
      : "Money in needs an income category",
  );
}
