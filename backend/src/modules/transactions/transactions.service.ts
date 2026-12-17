import { and, eq } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { wallets } from "../../infrastructure/database/schema/index.js";
import type {
  AuditChanges,
  TransactionRow,
  WalletRow,
} from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { applyCategories } from "../categorization/apply.js";
import { createCategoriesRepository } from "../categories/categories.repository.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";
import { resolveAmounts } from "./amounts.js";
import { decodeCursor, encodeCursor } from "./cursor.js";
import { createSplitsRepository } from "./splits.repository.js";
import { sumOf } from "./splits.service.js";
import {
  createTransactionsRepository,
  type TransactionFilters,
  type TransactionsRepository,
} from "./transactions.repository.js";

export interface NewTransactionInput {
  walletId: string;
  amount: string;
  currency?: string | undefined;
  settlementAmount?: string | undefined;
  description: string;
  categoryId?: string | null | undefined;
  occurredAt?: Date | undefined;
}

export interface TransactionChanges {
  walletId?: string | undefined;
  amount?: string | undefined;
  currency?: string | undefined;
  settlementAmount?: string | undefined;
  description?: string | undefined;
  categoryId?: string | null | undefined;
  occurredAt?: Date | undefined;
  /** The purchase a refund gives money back for; null removes the link. */
  refundOf?: string | null | undefined;
}

/** Audited fields, under their API names. */
const AUDITED: Record<string, (row: TransactionRow) => string | null> = {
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

/** The audited values that differ between two states; null stands for "no row". */
function diff(before: TransactionRow | null, after: TransactionRow | null): AuditChanges {
  const changes: AuditChanges = {};

  for (const [field, read] of Object.entries(AUDITED)) {
    const from = before ? read(before) : null;
    const to = after ? read(after) : null;

    if (from !== to) changes[field] = { from, to };
  }

  return changes;
}

interface LockedPair {
  row: TransactionRow;
  counterpart: TransactionRow | undefined;
}

/** The transfer link changed between reading it and locking the rows. */
class TransferLinkChanged extends Error {}

const LOCK_ATTEMPTS = 5;

/**
 * Locks a live transaction together with its transfer counterpart. Both rows are
 * locked by one statement in id order, the same order linking uses, so requests
 * on either side of a transfer cannot deadlock.
 *
 * The counterpart is first read without a lock. If the link changes before the
 * rows are locked, the savepoint is rolled back, which releases those locks,
 * and it starts again: a lock is never added while a later id is already held.
 */
async function lockWithCounterpart(tx: Database, userId: string, id: string): Promise<LockedPair> {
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

/** Clears both links of a transfer, with an audit entry for each side. */
async function unlinkPair(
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

/**
 * The link of a refund to its purchase (Q22: a refund is its own transaction,
 * optionally linked). The refund must be money in and not a transfer; the
 * purchase must be the user's own, live, money out and not a transfer.
 * Returns the id to store, or null to remove the link.
 */
async function checkRefundLink(
  repo: TransactionsRepository,
  userId: string,
  refund: TransactionRow,
  purchaseId: string | null,
): Promise<string | null> {
  if (purchaseId === null) return null;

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

  const purchase = await repo.find(userId, purchaseId);

  if (!purchase) throw transactionNotFound();

  if (new Decimal(purchase.settlementAmount).gte(0) || purchase.transferTransactionId) {
    throw new AppError(
      409,
      "refund_target_must_be_purchase",
      "A refund can only refer to a purchase: money out, not a transfer",
    );
  }

  return purchase.id;
}

const transactionNotFound = () => notFound("transaction_not_found", "Transaction not found");

/** The user's wallet, locked against changes; new money may not go into an archived one. */
async function lockWallet(
  tx: Database,
  userId: string,
  walletId: string,
  options: { mustBeActive: boolean },
): Promise<WalletRow> {
  const wallet = await createWalletsRepository(tx).findOwned(userId, walletId, "share");

  if (!wallet) throw walletNotFound();

  if (options.mustBeActive && wallet.archivedAt) {
    throw new AppError(409, "wallet_archived", "The wallet is archived");
  }

  return wallet;
}

/** The category must be a system one or the user's own; locked until commit. */
async function lockCategory(tx: Database, userId: string, categoryId: string): Promise<void> {
  const category = await createCategoriesRepository(tx).findVisible(userId, categoryId, "share");

  if (!category) throw categoryNotFound();
}

export function createTransactionsService(deps: { db: Database }) {
  const { db } = deps;

  return {
    /** The user's wallets that are savings jars. */
    async jarWalletIds(userId: string): Promise<Set<string>> {
      const rows = await db
        .select({ id: wallets.id })
        .from(wallets)
        .where(and(eq(wallets.userId, userId), eq(wallets.kind, "jar")));

      return new Set(rows.map((row) => row.id));
    },

    async list(
      userId: string,
      query: TransactionFilters & { limit: number; cursor?: string | undefined },
    ): Promise<{ rows: TransactionRow[]; nextCursor: string | null }> {
      const { limit, cursor, search, ...filters } = query;

      // One extra row tells whether there is a next page.
      const found = await createTransactionsRepository(db).list(
        userId,
        { ...filters, search: search === undefined ? undefined : normalizeText(search) },
        { limit: limit + 1, after: cursor === undefined ? undefined : decodeCursor(cursor) },
      );

      const rows = found.slice(0, limit);
      const last = rows.at(-1);

      const nextCursor =
        found.length > limit && last
          ? encodeCursor({ occurredAt: last.occurredAt.toISOString(), id: last.id })
          : null;

      return { rows, nextCursor };
    },

    async createManual(userId: string, input: NewTransactionInput): Promise<TransactionRow> {
      return db.transaction(async (tx) => {
        if (input.categoryId) await lockCategory(tx, userId, input.categoryId);

        const wallet = await lockWallet(tx, userId, input.walletId, { mustBeActive: true });
        const currency = input.currency ?? wallet.currency;

        const amounts = resolveAmounts({
          amount: input.amount,
          currency,
          walletCurrency: wallet.currency,
          settlementAmount: input.settlementAmount,
        });

        const repo = createTransactionsRepository(tx);

        const row = await repo.insert({
          userId,
          walletId: wallet.id,
          source: "manual",
          occurredAt: input.occurredAt ?? new Date(),
          ...amounts,
          currency,
          settlementCurrency: wallet.currency,
          description: input.description,
          normalizedDescription: normalizeText(input.description),
          categoryId: input.categoryId ?? null,
          categorySource: input.categoryId ? "manual" : null,
          categoryOverridden: Boolean(input.categoryId),
        });

        await repo.addAuditEntry({
          userId,
          transactionId: row.id,
          action: "create",
          changes: diff(null, row),
        });

        await applyCategories(tx, [row]);

        return (await repo.find(userId, row.id)) as TransactionRow;
      });
    },

    /**
     * Manual transactions can be edited freely. For imported and bank-synced
     * ones only the category can change: their source data is never rewritten.
     */
    async update(userId: string, id: string, changes: TransactionChanges): Promise<TransactionRow> {
      return db.transaction(async (tx) => {
        // The category is locked before the transaction row, the same order as
        // deleting a category, so the two cannot deadlock.
        if (changes.categoryId) await lockCategory(tx, userId, changes.categoryId);

        const repo = createTransactionsRepository(tx);
        const { row: before } = await lockWithCounterpart(tx, userId, id);

        const { categoryId, refundOf, ...sourceChanges } = changes;
        const editsSourceData = Object.values(sourceChanges).some((value) => value !== undefined);

        if (editsSourceData && before.source !== "manual") {
          throw new AppError(
            409,
            "source_data_immutable",
            "Only the category of an imported or bank transaction can be changed",
          );
        }

        const values: Parameters<typeof repo.update>[2] = {};

        if (categoryId !== undefined) {
          values.categoryId = categoryId;
          values.categorySource = "manual";
          values.categoryOverridden = true;
        }

        if (refundOf !== undefined) {
          values.refundOfTransactionId = await checkRefundLink(repo, userId, before, refundOf);
        }

        if (editsSourceData) {
          const walletId = changes.walletId ?? before.walletId;

          const wallet = await lockWallet(tx, userId, walletId, {
            mustBeActive: walletId !== before.walletId,
          });

          const currency = changes.currency ?? before.currency;
          const amount = changes.amount ?? before.amount;

          const moneyChanged =
            !new Decimal(amount).eq(new Decimal(before.amount)) ||
            currency !== before.currency ||
            wallet.currency !== before.settlementCurrency;

          // The old charge is only still true if nothing it depends on changed.
          const keptSettlement =
            moneyChanged || currency === wallet.currency ? undefined : before.settlementAmount;

          const amounts = resolveAmounts({
            amount,
            currency,
            walletCurrency: wallet.currency,
            settlementAmount: changes.settlementAmount ?? keptSettlement,
          });

          // Editing re-validates the parts of a split (Q22): they must still cover the amount.
          const parts = await createSplitsRepository(tx).forTransaction(userId, id);

          if (
            parts.length > 0 &&
            (wallet.currency !== before.settlementCurrency ||
              !sumOf(parts).eq(new Decimal(amounts.settlementAmount)))
          ) {
            throw new AppError(
              409,
              "split_sum_mismatch",
              "The parts of the split no longer add up to the amount: remove the split or change it first",
            );
          }

          // A transfer moves money between two wallets in opposite directions.
          if (
            before.transferTransactionId &&
            (wallet.id !== before.walletId ||
              new Decimal(amounts.settlementAmount).isNegative() !==
                new Decimal(before.settlementAmount).isNegative())
          ) {
            throw new AppError(
              409,
              "transfer_linked",
              "Unmark the transfer before changing the wallet or the direction of the amount",
            );
          }

          // A refund that is no longer money in is no longer a refund.
          if (
            before.refundOfTransactionId &&
            refundOf === undefined &&
            !new Decimal(amounts.settlementAmount).gt(0)
          ) {
            values.refundOfTransactionId = null;
          }

          // The day or currency may have changed: the rates job links the new rate.
          values.rateId = null;

          Object.assign(values, amounts, {
            walletId: wallet.id,
            currency,
            settlementCurrency: wallet.currency,
          });

          if (changes.occurredAt) values.occurredAt = changes.occurredAt;

          if (changes.description !== undefined) {
            values.description = changes.description;
            values.normalizedDescription = normalizeText(changes.description);
          }
        }

        if (Object.keys(values).length === 0) return before;

        let after = await repo.update(userId, id, values);

        // A new description or direction may mean another category.
        if (editsSourceData) {
          await applyCategories(tx, [after]);
          after = (await repo.find(userId, id)) as TransactionRow;
        }

        const audited = diff(before, after);

        if (Object.keys(audited).length > 0) {
          await repo.addAuditEntry({
            userId,
            transactionId: id,
            action: "update",
            changes: audited,
          });
        }

        return after;
      });
    },

    /**
     * Manual transactions are removed. Imported and bank-synced ones are only
     * hidden, so importing or syncing again does not bring them back.
     */
    async delete(userId: string, id: string): Promise<void> {
      await db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);
        const { row, counterpart } = await lockWithCounterpart(tx, userId, id);

        // A transfer is one movement of money: deleting a side deletes both. The link is
        // dropped first so that neither row points at one that is gone.
        if (counterpart) await unlinkPair(repo, userId, row, counterpart);

        for (const doomed of counterpart ? [row, counterpart] : [row]) {
          await repo.addAuditEntry({
            userId,
            transactionId: doomed.id,
            action: "delete",
            changes: diff(doomed, null),
          });

          if (doomed.source === "manual") await repo.hardDelete(userId, doomed.id);
          else await repo.softDelete(userId, doomed.id);
        }
      });
    },

    /**
     * Links two of the user's transactions as the two sides of an internal
     * transfer (Q12: marked by hand; nothing is matched automatically). The
     * amounts need not be equal: a fee or a currency conversion makes them differ.
     */
    async markTransfer(
      userId: string,
      id: string,
      counterpartId: string,
    ): Promise<{ transaction: TransactionRow; counterpart: TransactionRow }> {
      if (id === counterpartId) {
        throw new AppError(
          400,
          "transfer_same_transaction",
          "A transaction cannot be a transfer to itself",
        );
      }

      return db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);
        const rows = await repo.findManyForUpdate(userId, [id, counterpartId]);

        const first = rows.find((row) => row.id === id);
        const second = rows.find((row) => row.id === counterpartId);

        if (!first || !second) throw transactionNotFound();

        // Repeating the request is not an error.
        if (
          first.transferTransactionId === second.id &&
          second.transferTransactionId === first.id
        ) {
          return { transaction: first, counterpart: second };
        }

        const divided = await createSplitsRepository(tx).forTransactions(userId, [
          first.id,
          second.id,
        ]);

        if (divided.size > 0) {
          throw new AppError(
            409,
            "transaction_is_split",
            "A split transaction cannot be part of a transfer: remove the split first",
          );
        }

        if (first.transferTransactionId || second.transferTransactionId) {
          throw new AppError(
            409,
            "transaction_already_transfer",
            "One of the transactions is already part of a transfer",
          );
        }

        if (first.walletId === second.walletId) {
          throw new AppError(
            400,
            "transfer_same_wallet",
            "The two sides of a transfer must be in different wallets",
          );
        }

        const firstOut = new Decimal(first.settlementAmount).isNegative();
        const secondOut = new Decimal(second.settlementAmount).isNegative();
        const bothNonZero =
          !new Decimal(first.settlementAmount).isZero() &&
          !new Decimal(second.settlementAmount).isZero();

        if (!bothNonZero || firstOut === secondOut) {
          throw new AppError(
            400,
            "transfer_directions_must_differ",
            "One side of a transfer must be money out and the other money in",
          );
        }

        // A transfer is not a refund: a link a refund had is removed.
        const transaction = await repo.update(userId, first.id, {
          transferTransactionId: second.id,
          refundOfTransactionId: null,
        });
        const counterpart = await repo.update(userId, second.id, {
          transferTransactionId: first.id,
          refundOfTransactionId: null,
        });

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
      });
    },

    /** Unlinks both sides of a transfer. A transaction that is not a transfer is returned as is. */
    async unmarkTransfer(
      userId: string,
      id: string,
    ): Promise<{ transaction: TransactionRow; counterpart?: TransactionRow }> {
      return db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);
        const { row, counterpart } = await lockWithCounterpart(tx, userId, id);

        if (!counterpart) return { transaction: row };

        return unlinkPair(repo, userId, row, counterpart);
      });
    },
  };
}

export type TransactionsService = ReturnType<typeof createTransactionsService>;
