import type { SplitInput, Transaction } from "@/api/schemas.ts";
import { parseAmountInput, withoutSign } from "@/lib/amount-input.ts";
import { compareAmounts, subtractAmounts, sumAmounts } from "@/lib/money.ts";

export interface DraftPart {
  amount: string;
  categoryId: string;
  note: string;
}

export const MAX_PARTS = 20;

export type SplitProblem = "invalidAmount" | "tooMany" | "over" | "needTwo";

export interface SplitEvaluation {
  remainder: string;
  assigned: string;
  problem: SplitProblem | null;
  parts: SplitInput[];
}

export function initialDrafts(transaction: Transaction): DraftPart[] {
  if (transaction.splits.length > 0) {
    return transaction.splits.map((part) => ({
      amount: withoutSign(part.amount),
      categoryId: part.category_id ?? "",
      note: part.note,
    }));
  }

  return [
    { amount: "", categoryId: "", note: "" },
    { amount: "", categoryId: "", note: "" },
  ];
}

export function evaluateSplit(
  transaction: Transaction,
  drafts: readonly DraftPart[],
  minorUnits: number,
): SplitEvaluation {
  const total = withoutSign(transaction.settlement_amount);

  const sign = transaction.settlement_amount.startsWith("-") ? "-" : "";

  const filled = drafts.filter((draft) => draft.amount.trim() !== "");

  const amounts = filled.map((draft) => parseAmountInput(draft.amount, { minorUnits }));

  if (amounts.includes(null)) {
    return { remainder: total, assigned: "0", problem: "invalidAmount", parts: [] };
  }

  const valid = amounts as string[];

  const assigned = sumAmounts(valid);
  const remainder = subtractAmounts(total, assigned);

  const parts: SplitInput[] = filled.map((draft, index) => ({
    amount: `${sign}${valid[index]}`,
    category_id: draft.categoryId || null,
    note: draft.note.trim(),
  }));

  if (compareAmounts(remainder, "0") < 0) {
    return { remainder, assigned, problem: "over", parts };
  }

  if (compareAmounts(remainder, "0") > 0) {
    parts.push({ amount: `${sign}${remainder}`, category_id: transaction.category_id, note: "" });
  }

  const problem: SplitProblem | null =
    parts.length > MAX_PARTS ? "tooMany" : parts.length < 2 ? "needTwo" : null;

  return { remainder, assigned, problem, parts };
}
