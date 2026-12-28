import type { TransactionRow } from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";

import { diff } from "./audit-diff.js";
import { transactionNotFound } from "./errors.js";
import { type TransactionsRepository } from "./transactions.repository.js";

export function checkRefundsFit(
  purchase: TransactionRow,
  refunds: readonly TransactionRow[],
): void {
  if (refunds.some((refund) => refund.settlementCurrency !== purchase.settlementCurrency)) {
    throw new AppError(
      409,
      "refund_currency_mismatch",
      "A refund and its purchase must be settled in the same currency",
    );
  }

  const returned = refunds.reduce(
    (sum, refund) => sum.plus(new Decimal(refund.settlementAmount)),
    new Decimal(0),
  );

  if (returned.gt(new Decimal(purchase.settlementAmount).negated())) {
    throw new AppError(
      409,
      "refund_exceeds_purchase",
      "The refunds of a purchase cannot add up to more than the purchase",
    );
  }
}

export async function checkRefundLink(
  repo: TransactionsRepository,
  userId: string,
  refund: TransactionRow,
  purchaseId: string,
): Promise<void> {
  if (purchaseId === refund.id) {
    throw new AppError(400, "refund_same_transaction", "A refund cannot refer to itself");
  }

  if (new Decimal(refund.settlementAmount).lte(0) || refund.transferTransactionId) {
    throw new AppError(
      409,
      "refund_must_be_income",
      "Only money coming in, and not a transfer, can be a refund",
    );
  }

  const purchase = await repo.findForUpdate(userId, purchaseId);

  if (!purchase) throw transactionNotFound();

  if (new Decimal(purchase.settlementAmount).gte(0) || purchase.transferTransactionId) {
    throw new AppError(
      409,
      "refund_target_must_be_purchase",
      "A refund can only refer to a purchase: money out, not a transfer",
    );
  }

  const others = (await repo.refundsOf(userId, purchase.id)).filter((row) => row.id !== refund.id);

  checkRefundsFit(purchase, [...others, refund]);
}

export async function unlinkRefunds(
  repo: TransactionsRepository,
  userId: string,
  purchaseId: string,
): Promise<string[]> {
  const refunds = await repo.refundsOf(userId, purchaseId);

  for (const before of refunds) {
    const after = await repo.update(userId, before.id, { refundOfTransactionId: null });

    await repo.addAuditEntry({
      userId,
      transactionId: before.id,
      action: "update",
      changes: diff(before, after),
    });
  }

  return refunds.map((refund) => refund.id);
}

export async function relinkRefund(
  repo: TransactionsRepository,
  userId: string,
  refund: TransactionRow,
  purchaseId: string,
): Promise<boolean> {
  try {
    await checkRefundLink(repo, userId, refund, purchaseId);
  } catch (err) {
    if (err instanceof AppError) return false;

    throw err;
  }

  return true;
}
