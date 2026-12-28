import { and, eq, gte, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";

import type { Database } from "../../../infrastructure/database/client.js";
import {
  transactions,
  wallets,
  type MonobankAccountRow,
  type TransactionRow,
} from "../../../infrastructure/database/schema/index.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { shareRefund } from "../../analytics/analytics.calculations.js";
import { createSplitsRepository } from "../../transactions/splits.repository.js";
import { createTransactionsRepository } from "../../transactions/transactions.repository.js";

import { STATEMENT_PAGE_SIZE, type StatementItem } from "./client.js";

const REPLACEMENT_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

export async function offsetInitialBalance(
  tx: Database,
  account: Pick<MonobankAccountRow, "walletId" | "userId">,
  delta: Decimal,
) {
  if (delta.isZero()) return;

  await tx
    .update(wallets)
    .set({
      initialBalance: sql`${wallets.initialBalance} - ${delta.toFixed()}::numeric`,
      updatedAt: sql`now()`,
    })
    .where(and(eq(wallets.id, account.walletId), eq(wallets.userId, account.userId)));
}

export async function reviveRemoved(
  tx: Database,
  account: MonobankAccountRow,
  rows: TransactionRow[],
): Promise<void> {
  const repo = createTransactionsRepository(tx);

  let offset = new Decimal(0);

  for (const row of rows) {
    if (!row.deletedAt) continue;

    if (!(await repo.lastDeletion(account.userId, row.id))?.["removed_by_bank"]) continue;

    await repo.restore(account.userId, row.id);

    await repo.addAuditEntry({
      userId: account.userId,
      transactionId: row.id,
      action: "update",
      changes: { deleted_at: { from: row.deletedAt.toISOString(), to: null } },
    });

    if (row.occurredAt <= account.connectedAt) offset = offset.add(row.settlementAmount);

    row.deletedAt = null;
  }

  await offsetInitialBalance(tx, account, offset);
}

function replacementOf(hold: TransactionRow, listed: TransactionRow[]): TransactionRow | undefined {
  const amount = new Decimal(hold.settlementAmount);

  const distance = (row: TransactionRow) =>
    Math.abs(row.occurredAt.getTime() - hold.occurredAt.getTime());

  const sameAmount = (row: TransactionRow) => new Decimal(row.settlementAmount).eq(amount);

  return listed
    .filter(
      (row) =>
        row.createdAt >= hold.createdAt &&
        !row.deletedAt &&
        !row.categoryOverridden &&
        !row.transferTransactionId &&
        !row.refundOfTransactionId &&
        new Decimal(row.settlementAmount).isNegative() === amount.isNegative() &&
        distance(row) <= REPLACEMENT_WINDOW_MS &&
        (row.normalizedDescription === hold.normalizedDescription ||
          (sameAmount(row) && row.mcc === hold.mcc)),
    )
    .toSorted(
      (a, b) => Number(sameAmount(b)) - Number(sameAmount(a)) || distance(a) - distance(b),
    )[0];
}

async function carryOver(
  tx: Database,
  userId: string,
  hold: TransactionRow,
  next: TransactionRow,
): Promise<void> {
  const repo = createTransactionsRepository(tx);
  const splits = createSplitsRepository(tx);

  const values: Parameters<typeof repo.update>[2] = {};

  if (hold.categoryOverridden) {
    values.categoryId = hold.categoryId;
    values.categorySource = hold.categorySource;
    values.categoryOverridden = true;
  }

  if (hold.refundOfTransactionId) values.refundOfTransactionId = hold.refundOfTransactionId;

  if (hold.merchantName && hold.merchantName !== hold.counterpartyName) {
    values.merchantName = hold.merchantName;
  }

  const parts = await splits.forTransaction(userId, hold.id);

  if (parts.length > 0 && (await splits.forTransaction(userId, next.id)).length === 0) {
    const shares = shareRefund(next.settlementAmount, parts, next.settlementCurrency);

    if (shares.every((share) => !new Decimal(share.amount).isZero())) {
      await splits.insertMany(
        shares.map(({ position, amount, categoryId, note }) => ({
          userId,
          transactionId: next.id,
          position,
          amount,
          categoryId,
          note,
        })),
      );
    }
  }

  const otherSide = hold.transferTransactionId;

  await repo.update(userId, hold.id, { transferTransactionId: null, refundOfTransactionId: null });

  if (otherSide) {
    values.transferTransactionId = otherSide;

    await repo.update(userId, otherSide, { transferTransactionId: next.id });
  }

  if (Object.keys(values).length > 0) await repo.update(userId, next.id, values);

  let returned = new Decimal(0);

  for (const refund of await repo.refundsOf(userId, hold.id)) {
    returned = returned.plus(refund.settlementAmount);

    const fits =
      refund.settlementCurrency === next.settlementCurrency &&
      returned.lte(new Decimal(next.settlementAmount).negated());

    await repo.update(userId, refund.id, { refundOfTransactionId: fits ? next.id : null });

    await repo.addAuditEntry({
      userId,
      transactionId: refund.id,
      action: "update",
      changes: { refund_of: { from: hold.id, to: fits ? next.id : null } },
    });
  }
}

async function untie(tx: Database, userId: string, hold: TransactionRow): Promise<void> {
  const repo = createTransactionsRepository(tx);

  for (const refund of await repo.refundsOf(userId, hold.id)) {
    await repo.update(userId, refund.id, { refundOfTransactionId: null });

    await repo.addAuditEntry({
      userId,
      transactionId: refund.id,
      action: "update",
      changes: { refund_of: { from: hold.id, to: null } },
    });
  }

  if (hold.transferTransactionId) {
    await repo.update(userId, hold.transferTransactionId, { transferTransactionId: null });
    await repo.update(userId, hold.id, { transferTransactionId: null });
  }
}

export async function dropReplacedHolds(
  tx: Database,
  account: MonobankAccountRow,
  window: { from: Date; to: Date },
  items: StatementItem[],
): Promise<number> {
  if (items.length === 0) return 0;

  const oldest =
    items.length >= STATEMENT_PAGE_SIZE ? Math.min(...items.map((i) => i.time)) : undefined;

  const from = oldest === undefined ? window.from : new Date((oldest + 1) * 1000);

  const ids = items.map((item) => item.id);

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
        notInArray(transactions.providerTransactionId, ids),
      ),
    )
    .for("update");

  if (gone.length === 0) return 0;

  const listed = await tx
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.walletId, account.walletId),
        inArray(transactions.providerTransactionId, ids),
      ),
    )
    .for("update");

  const repo = createTransactionsRepository(tx);
  const taken = new Set<string>();

  for (const hold of gone) {
    const next = replacementOf(
      hold,
      listed.filter((row) => !taken.has(row.id)),
    );

    if (next) {
      taken.add(next.id);

      await carryOver(tx, account.userId, hold, next);
    } else {
      await untie(tx, account.userId, hold);
    }

    await repo.softDelete(account.userId, hold.id);

    await repo.addAuditEntry({
      userId: account.userId,
      transactionId: hold.id,
      action: "delete",
      changes: {
        removed_by_bank: { from: null, to: "true" },
        ...(next ? { replaced_by: { from: null, to: next.id } } : {}),
      },
    });
  }

  await offsetInitialBalance(
    tx,
    account,
    gone
      .filter((row) => row.occurredAt <= account.connectedAt)
      .reduce((sum, row) => sum.sub(row.settlementAmount), new Decimal(0)),
  );

  return gone.length;
}
