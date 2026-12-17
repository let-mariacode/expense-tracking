import type { RawCell } from "../../infrastructure/database/schema/index.js";
import type { Decimal } from "../../shared/money/decimal.js";

import { RowError, RowSkip, type NormalizedTransaction, type RowOutcome } from "./types.js";
import { checkedMoney } from "./values.js";

export interface TransactionFields {
  occurredAt: Date;
  amount: Decimal;
  currency: string;
  settlementAmount: Decimal;
  settlementCurrency: string;
  walletCurrency: string;
  description: string;
  providerTransactionId?: string | undefined;
}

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
