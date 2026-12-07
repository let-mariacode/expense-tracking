import { and, eq, sql } from "drizzle-orm";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankRawItems,
  wallets,
  type MonobankAccountRow,
} from "../../../infrastructure/database/schema/index.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { dedupFingerprint } from "../../statement-import/fingerprint.js";
import { ingestTransactions } from "../../statement-import/ingest.js";
import type { StatementItem } from "./client.js";
import { toTransaction } from "./mapping.js";

/**
 * Stores statement items of one account, from a sync or a webhook. Idempotent
 * through the bank's transaction id. Returns how many were new.
 *
 * A new movement from before the connection is already inside the balance the
 * bank reported then, so the wallet's initial balance is moved back by it: the
 * ledger balance keeps matching the bank while history is added. Pass a
 * database transaction so both happen together or not at all.
 */
export async function ingestStatementItems(
  tx: Database,
  account: MonobankAccountRow,
  walletCurrency: string,
  items: StatementItem[],
): Promise<number> {
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];

  const rows = unique.flatMap((item) => {
    const transaction = toTransaction(item, walletCurrency);

    if (!transaction) return [];

    return [
      {
        item,
        transaction,
        mcc: item.mcc ? String(item.mcc).padStart(4, "0") : undefined,
        fingerprint: dedupFingerprint(account.walletId, transaction, 0),
      },
    ];
  });

  if (rows.length === 0) return 0;

  const inserted = await ingestTransactions(
    tx,
    {
      userId: account.userId,
      walletId: account.walletId,
      walletCurrency,
      batchId: account.id,
      source: "monobank",
    },
    rows,
  );

  await tx
    .insert(monobankRawItems)
    .values(
      rows.map(({ item }) => ({
        walletId: account.walletId,
        providerTransactionId: item.id,
        raw: item as Record<string, unknown>,
      })),
    )
    .onConflictDoUpdate({
      target: [monobankRawItems.walletId, monobankRawItems.providerTransactionId],
      set: { raw: sql`excluded.raw`, updatedAt: sql`now()` },
    });

  const alreadyCounted = rows.reduce(
    (sum, row, index) =>
      inserted[index] && row.transaction.occurredAt <= account.connectedAt
        ? sum.add(row.transaction.settlementAmount)
        : sum,
    new Decimal(0),
  );

  if (!alreadyCounted.isZero()) {
    await tx
      .update(wallets)
      .set({
        initialBalance: sql`${wallets.initialBalance} - ${alreadyCounted.toFixed()}::numeric`,
        updatedAt: sql`now()`,
      })
      .where(and(eq(wallets.id, account.walletId), eq(wallets.userId, account.userId)));
  }

  return inserted.filter(Boolean).length;
}
