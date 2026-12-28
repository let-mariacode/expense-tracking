import type { Database } from "../../infrastructure/database/client.js";
import type { TransactionRow } from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";

import { diff } from "./audit-diff.js";
import { transactionNotFound } from "./errors.js";
import {
  createTransactionsRepository,
  type TransactionsRepository,
} from "./transactions.repository.js";

interface LockedPair {
  row: TransactionRow;
  counterpart: TransactionRow | undefined;
}

class TransferLinkChanged extends Error {}

const LOCK_ATTEMPTS = 5;

export async function lockWithCounterpart(
  tx: Database,
  userId: string,
  id: string,
): Promise<LockedPair> {
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) {
    const seen = await createTransactionsRepository(tx).find(userId, id);

    if (!seen) throw transactionNotFound();

    const ids = seen.transferTransactionId ? [id, seen.transferTransactionId] : [id];

    try {
      return await tx.transaction(async (savepoint) => {
        const rows = await createTransactionsRepository(savepoint).findManyForUpdate(userId, ids);

        const row = rows.find((candidate) => candidate.id === id);

        if (!row) throw transactionNotFound();

        if (row.transferTransactionId === null) return { row, counterpart: undefined };

        const counterpart = rows.find((candidate) => candidate.id === row.transferTransactionId);

        if (!counterpart) throw new TransferLinkChanged();

        return { row, counterpart };
      });
    } catch (err) {
      if (!(err instanceof TransferLinkChanged)) throw err;
    }
  }

  throw new AppError(409, "transaction_changed", "The transaction was changed, try again");
}

export async function unlinkPair(
  repo: TransactionsRepository,
  userId: string,
  first: TransactionRow,
  second: TransactionRow,
): Promise<{ transaction: TransactionRow; counterpart: TransactionRow }> {
  const transaction = await repo.update(userId, first.id, { transferTransactionId: null });
  const counterpart = await repo.update(userId, second.id, { transferTransactionId: null });

  for (const [before, after] of [
    [first, transaction],
    [second, counterpart],
  ] as const) {
    await repo.addAuditEntry({
      userId,
      transactionId: before.id,
      action: "update",
      changes: diff(before, after),
    });
  }

  return { transaction, counterpart };
}
