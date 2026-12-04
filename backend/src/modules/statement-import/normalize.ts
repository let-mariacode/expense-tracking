import type { RawCell } from "../../infrastructure/database/schema/index.js";
import type { Decimal } from "../../shared/money/decimal.js";
import { RowError, RowSkip, type NormalizedTransaction, type RowOutcome } from "./types.js";
import { checkedMoney } from "./values.js";

export interface TransactionFields {
  occurredAt: Date;
  /** Signed amount in the transaction currency. */
  amount: Decimal;
  currency: string;
  /** Signed amount charged to the wallet; it must be in the wallet currency. */
  settlementAmount: Decimal;
  settlementCurrency: string;
  walletCurrency: string;
  description: string;
  providerTransactionId?: string | undefined;
}

/**
 * The rules every parser shares, applied last: the common form of a
 * transaction, or a RowError / RowSkip saying why the row is not one.
 *
 * - The statement must be in the wallet's currency: the wallet's balance is a
 *   plain sum of settlement amounts.
 * - A zero amount moves no money: skipped, not an error.
 * - The amount and the settlement amount have the same sign; in the same
 *   currency they are equal. These are also database constraints.
 */
export function toNormalizedTransaction(fields: TransactionFields): NormalizedTransaction {
  if (fields.settlementCurrency !== fields.walletCurrency) {
    throw new RowError(
      "currency_mismatch",
      `The row is in ${fields.settlementCurrency}, the wallet is in ${fields.walletCurrency}`,
    );
  }

  if (fields.amount.isZero() && fields.settlementAmount.isZero()) {
    throw new RowSkip("zero_amount", "The amount is zero");
  }

  if (fields.amount.isZero() || fields.settlementAmount.isZero()) {
    throw new RowError("invalid_amount", "One of the amounts is zero and the other is not");
  }

  if (fields.amount.isNegative() !== fields.settlementAmount.isNegative()) {
    throw new RowError(
      "sign_mismatch",
      "The amount and the amount in the wallet currency have different signs",
    );
  }

  if (fields.currency === fields.settlementCurrency && !fields.amount.eq(fields.settlementAmount)) {
    throw new RowError("amount_mismatch", "Both amounts are in the same currency but differ");
  }

  const providerId = fields.providerTransactionId?.trim();

  return {
    occurredAt: fields.occurredAt,
    amount: checkedMoney(fields.amount, fields.currency),
    currency: fields.currency,
    settlementAmount: checkedMoney(fields.settlementAmount, fields.settlementCurrency),
    description: fields.description.trim(),
    ...(providerId ? { providerTransactionId: providerId } : {}),
  };
}

/** Runs a row parser and turns its failures into the outcome of that row. */
export function rowOutcome(
  rowNumber: number,
  raw: RawCell[],
  build: () => NormalizedTransaction,
): RowOutcome {
  try {
    return { kind: "transaction", rowNumber, transaction: build(), raw };
  } catch (err) {
    if (err instanceof RowSkip)
      return { kind: "skipped", rowNumber, code: err.code, message: err.message, raw };

    if (err instanceof RowError)
      return { kind: "error", rowNumber, code: err.code, message: err.message, raw };

    throw err;
  }
}
