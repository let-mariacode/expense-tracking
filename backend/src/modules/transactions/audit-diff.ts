import type { AuditChanges, TransactionRow } from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";

const AUDITED: Record<string, (row: TransactionRow) => string | null> = {
  merchant_name: (row) => row.merchantName,
  wallet_id: (row) => row.walletId,
  occurred_at: (row) => row.occurredAt.toISOString(),
  amount: (row) => serializeMoney(new Decimal(row.amount), row.currency),
  currency: (row) => row.currency,
  settlement_amount: (row) =>
    serializeMoney(new Decimal(row.settlementAmount), row.settlementCurrency),
  settlement_currency: (row) => row.settlementCurrency,
  description: (row) => row.description,
  category_id: (row) => row.categoryId,
  transfer_transaction_id: (row) => row.transferTransactionId,
  refund_of: (row) => row.refundOfTransactionId,
};

export function diff(before: TransactionRow | null, after: TransactionRow | null): AuditChanges {
  const changes: AuditChanges = {};

  for (const [field, read] of Object.entries(AUDITED)) {
    const from = before ? read(before) : null;
    const to = after ? read(after) : null;

    if (from !== to) changes[field] = { from, to };
  }

  return changes;
}
