import { and, eq, gte, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankRawItems,
  transactionSplits,
  transactions,
  wallets,
  type MonobankAccountRow,
} from "../../../infrastructure/database/schema/index.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { dedupFingerprint } from "../../statement-import/fingerprint.js";
import { ingestTransactions } from "../../statement-import/ingest.js";
import { STATEMENT_PAGE_SIZE, type StatementItem } from "./client.js";
import { toDetails, toTransaction } from "./mapping.js";

type Mutation = Pick<MonobankAccountRow, "walletId" | "userId" | "connectedAt">;

/**
 * Moves the wallet's initial balance by what a change did to movements from
 * before the connection: those are inside the balance the bank reported then,
 * so the ledger balance must not move when they change.
 */
async function offsetInitialBalance(tx: Database, account: Mutation, delta: Decimal) {
  if (delta.isZero()) return;

  await tx
    .update(wallets)
    .set({
      initialBalance: sql`${wallets.initialBalance} - ${delta.toFixed()}::numeric`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(wallets.id, account.walletId), eq(wallets.userId, account.userId)));
}

/**
 * A hold the bank has since settled or changed. The stored row is updated in
 * place (the user's category, rules and edits stay), unless it has been split:
 * the parts were sized for the old amount, so only its status changes then.
 * Returns the ids of the items that were handled here and are not new.
 */
async function settleKnownItems(
  tx: Database,
  account: MonobankAccountRow,
  walletCurrency: string,
  items: StatementItem[],
): Promise<Set<string>> {
  const known = await tx
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.walletId, account.walletId),
        inArray(
          transactions.providerTransactionId,
          items.map((item) => item.id),
        ),
      ),
    );

  const byId = new Map(known.map((row) => [row.providerTransactionId as string, row]));
  let offset = new Decimal(0);

  for (const item of items) {
    const row = byId.get(item.id);

    if (!row || row.status !== "pending" || row.deletedAt) continue;

    const transaction = toTransaction(item, walletCurrency);

    if (!transaction) continue;

    const settled = !item.hold;
    const changed =
      !new Decimal(row.settlementAmount).eq(transaction.settlementAmount) ||
      row.currency !== transaction.currency ||
      !new Decimal(row.amount).eq(transaction.amount);

    if (!settled && !changed) continue;

    const [split] = changed
      ? await tx
          .select({ id: transactionSplits.id })
          .from(transactionSplits)
          .where(eq(transactionSplits.transactionId, row.id))
          .limit(1)
      : [];

    const amounts =
      changed && !split
        ? {
            amount: transaction.amount,
            currency: transaction.currency,
            settlementAmount: transaction.settlementAmount,
            occurredAt: transaction.occurredAt,
            // The stored rate belonged to the old currency or day.
            rateId: null,
          }
        : {};

    await tx
      .update(transactions)
      .set({
        status: settled ? "posted" : "pending",
        ...amounts,
        ...toDetails(item, walletCurrency),
        updatedAt: sql`now()`,
      })
      .where(eq(transactions.id, row.id));

    if (changed && !split && row.occurredAt <= account.connectedAt) {
      offset = offset.add(new Decimal(transaction.settlementAmount).sub(row.settlementAmount));
    }
  }

  await offsetInitialBalance(tx, account, offset);

  return new Set(known.map((row) => row.providerTransactionId as string));
}

/**
 * Removes holds that the bank no longer lists: when a hold is settled the bank
 * may replace it with an item of another id, and the old one then disappears
 * from the statement. Only rows inside the part of the window that was really
 * received are judged, so a full page that cut the window short never deletes
 * anything it did not show.
 */
export async function dropReplacedHolds(
  tx: Database,
  account: MonobankAccountRow,
  window: { from: Date; to: Date },
  items: StatementItem[],
): Promise<number> {
  const oldest =
    items.length >= STATEMENT_PAGE_SIZE ? Math.min(...items.map((i) => i.time)) : undefined;
  const from = oldest === undefined ? window.from : new Date((oldest + 1) * 1000);

  const gone = await tx
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.walletId, account.walletId),
        eq(transactions.source, "monobank"),
        eq(transactions.status, "pending"),
        isNull(transactions.deletedAt),
        gte(transactions.occurredAt, from),
        lte(transactions.occurredAt, window.to),
        items.length > 0
          ? notInArray(
              transactions.providerTransactionId,
              items.map((item) => item.id),
            )
          : undefined,
      ),
    );

  if (gone.length === 0) return 0;

  await tx.delete(transactions).where(
    inArray(
      transactions.id,
      gone.map((row) => row.id),
    ),
  );

  await offsetInitialBalance(
    tx,
    account,
    gone
      .filter((row) => row.occurredAt <= account.connectedAt)
      .reduce((sum, row) => sum.sub(row.settlementAmount), new Decimal(0)),
  );

  return gone.length;
}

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
  const seen = await settleKnownItems(tx, account, walletCurrency, items);
  const unique = [...new Map(items.map((item) => [item.id, item])).values()];

  const rows = unique.flatMap((item) => {
    const transaction = toTransaction(item, walletCurrency);

    if (!transaction) return [];

    return [
      {
        item,
        transaction,
        pending: item.hold,
        details: toDetails(item, walletCurrency),
        mcc: item.mcc ? String(item.mcc).padStart(4, "0") : undefined,
        fingerprint: dedupFingerprint(account.walletId, transaction, 0),
      },
    ];
  });

  if (rows.length === 0) return 0;

  const fresh = rows.filter(({ item }) => !seen.has(item.id));

  const inserted =
    fresh.length === 0
      ? []
      : await ingestTransactions(
          tx,
          {
            userId: account.userId,
            walletId: account.walletId,
            walletCurrency,
            batchId: account.id,
            source: "monobank",
          },
          fresh,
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

  const alreadyCounted = fresh.reduce(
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
