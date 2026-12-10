import type { SplitInput, Transaction } from "@/api/schemas.ts";
import { parseAmountInput, withoutSign } from "@/lib/amount-input.ts";
import { compareAmounts, subtractAmounts, sumAmounts } from "@/lib/money.ts";

/** A part as the person edits it: a positive amount as typed, "" for no category. */
export interface DraftPart {
  amount: string;
  categoryId: string;
  note: string;
}

/** The most parts the API accepts, including the remainder part. */
export const MAX_PARTS = 20;

export type SplitProblem = "invalidAmount" | "tooMany" | "over" | "needTwo";

export interface SplitEvaluation {
  /** What is left of the purchase after the filled parts, as a positive amount. */
  remainder: string;
  /** What the filled parts add up to, as a positive amount. */
  assigned: string;
  /** Why the split cannot be saved yet. */
  problem: SplitProblem | null;
  /** The body to send: the filled parts and the remainder in the original category. */
  parts: SplitInput[];
}

/** The parts to start from: the saved ones, or two empty rows for a purchase not yet divided. */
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

/**
 * Works out what the editor shows and sends. Rows with no amount are skipped.
 * Whatever the filled rows leave of the purchase "stays" in its original
 * category (Q22) and is sent as one more part, so the parts always add up to
 * the transaction exactly. All sums are on decimal strings.
 */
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
