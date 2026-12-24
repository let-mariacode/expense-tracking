import { and, eq } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import type {
  AuditChanges,
  CategoryRow,
  TransactionRow,
  WalletRow,
} from "../../infrastructure/database/schema/index.js";
import { wallets } from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, notFound } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { createCategoriesRepository } from "../categories/categories.repository.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { applyCategories, kindOf } from "../categorization/apply.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";

import { resolveAmounts } from "./amounts.js";
import { assertCategoryFits } from "./category-kind.js";
import { decodeCursor, encodeCursor } from "./cursor.js";
import { assertBalanceInRange, assertNotTooFarAhead, claimKey, completeKey } from "./limits.js";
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

export interface NewTransferInput {
  fromWalletId: string;
  toWalletId: string;
  amount: string;
  receivedAmount?: string | undefined;
  description: string;
  occurredAt?: Date | undefined;
}

export interface TransactionChanges {
  walletId?: string | undefined;
  amount?: string | undefined;
  currency?: string | undefined;
  settlementAmount?: string | undefined;
  description?: string | undefined;
  merchantName?: string | null | undefined;
  categoryId?: string | null | undefined;
  occurredAt?: Date | undefined;
  refundOf?: string | null | undefined;
}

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

class TransferLinkChanged extends Error {}

const LOCK_ATTEMPTS = 5;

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

function checkRefundsFit(purchase: TransactionRow, refunds: readonly TransactionRow[]): void {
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

/** Checks the link of `refund` as it is about to be stored, holding the purchase until commit. */
async function checkRefundLink(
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

/** Removes the refund links that point at a row which stops being a purchase. */
async function unlinkRefunds(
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

/** Sets the link of `refund` to `purchaseId` if it still holds by the rules, and says whether. */
async function relinkRefund(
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

const reversed = (amount: string) => new Decimal(amount).negated().toFixed();

/** Stores a hand-entered row with its history; the wallet must already be locked. */
async function insertManual(
  tx: Database,
  userId: string,
  wallet: WalletRow,
  input: Omit<NewTransactionInput, "walletId">,
): Promise<TransactionRow> {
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

  await assertBalanceInRange(tx, wallet.id);

  return row;
}

const transactionNotFound = () => notFound("transaction_not_found", "Transaction not found");

async function lockWallet(
  tx: Database,
  userId: string,
  walletId: string,
  options: { mustBeActive: boolean },
): Promise<WalletRow> {
  // Writers of one wallet take turns, so that its balance limit is checked against all of them.
  const wallet = await createWalletsRepository(tx).findOwned(userId, walletId, "no key update");

  if (!wallet) throw walletNotFound();

  if (options.mustBeActive && wallet.archivedAt) {
    throw new AppError(409, "wallet_archived", "The wallet is archived");
  }

  return wallet;
}

async function lockCategory(
  tx: Database,
  userId: string,
  categoryId: string,
): Promise<CategoryRow> {
  const category = await createCategoriesRepository(tx).findVisible(userId, categoryId, "share");

  if (!category) throw categoryNotFound();

  return category;
}

export function createTransactionsService(deps: { db: Database }) {
  const { db } = deps;

  return {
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

    async createManual(
      userId: string,
      input: NewTransactionInput,
      idempotencyKey?: string,
    ): Promise<TransactionRow> {
      return db.transaction(async (tx) => {
        if (idempotencyKey !== undefined) {
          const known = await claimKey(tx, userId, idempotencyKey, input);

          // The row of the first request is returned even if it has been deleted since.
          if (known) {
            const [row] = await createTransactionsRepository(tx).findAnyForUpdate(userId, [known]);

            if (row) return row;
          }
        }

        if (input.occurredAt) await assertNotTooFarAhead(tx, userId, input.occurredAt);

        const category = input.categoryId
          ? await lockCategory(tx, userId, input.categoryId)
          : undefined;

        const wallet = await lockWallet(tx, userId, input.walletId, { mustBeActive: true });

        const repo = createTransactionsRepository(tx);

        if (category) {
          const money = resolveAmounts({
            amount: input.amount,
            currency: input.currency ?? wallet.currency,
            walletCurrency: wallet.currency,
            settlementAmount: input.settlementAmount,
          });

          assertCategoryFits(category, kindOf(money), false);
        }

        const row = await insertManual(tx, userId, wallet, input);

        if (idempotencyKey !== undefined) await completeKey(tx, userId, idempotencyKey, row.id);

        await applyCategories(tx, [row]);

        return (await repo.find(userId, row.id)) as TransactionRow;
      });
    },

    /** Both sides of a transfer and the link between them: all of it is stored, or nothing. */
    async createTransfer(
      userId: string,
      input: NewTransferInput,
      idempotencyKey?: string,
    ): Promise<{ transaction: TransactionRow; counterpart: TransactionRow }> {
      if (input.fromWalletId === input.toWalletId) {
        throw new AppError(
          400,
          "transfer_same_wallet",
          "The two sides of a transfer must be in different wallets",
        );
      }

      return db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);

        // One key covers both rows: the second one is kept under a name derived from it.
        const incomingKey = `${idempotencyKey}:in`;

        if (idempotencyKey !== undefined) {
          const known = await claimKey(tx, userId, idempotencyKey, input);
          const knownIncoming = await claimKey(tx, userId, incomingKey, input);

          if (known && knownIncoming) {
            const rows = await repo.findAnyForUpdate(userId, [known, knownIncoming]);

            return {
              transaction: rows.find((row) => row.id === known) as TransactionRow,
              counterpart: rows.find((row) => row.id === knownIncoming) as TransactionRow,
            };
          }
        }

        if (input.occurredAt) await assertNotTooFarAhead(tx, userId, input.occurredAt);

        // Always locked in the same order, so that opposite transfers cannot block each other.
        const locked = new Map<string, WalletRow>();

        for (const walletId of [input.fromWalletId, input.toWalletId].toSorted()) {
          locked.set(walletId, await lockWallet(tx, userId, walletId, { mustBeActive: true }));
        }

        const source = locked.get(input.fromWalletId) as WalletRow;
        const target = locked.get(input.toWalletId) as WalletRow;

        if (source.currency !== target.currency && input.receivedAmount === undefined) {
          throw invalidField("received_amount", "Required when the wallets' currencies differ");
        }

        const shared = {
          description: input.description,
          occurredAt: input.occurredAt ?? new Date(),
        };

        const out = await insertManual(tx, userId, source, {
          ...shared,
          amount: reversed(input.amount),
        });

        const incoming = await insertManual(tx, userId, target, {
          ...shared,
          amount: input.receivedAmount ?? input.amount,
        });

        const transaction = await repo.update(userId, out.id, {
          transferTransactionId: incoming.id,
        });

        const counterpart = await repo.update(userId, incoming.id, {
          transferTransactionId: out.id,
        });

        for (const [before, after] of [
          [out, transaction],
          [incoming, counterpart],
        ] as const) {
          await repo.addAuditEntry({
            userId,
            transactionId: before.id,
            action: "update",
            changes: diff(before, after),
          });
        }

        if (idempotencyKey !== undefined) {
          await completeKey(tx, userId, idempotencyKey, out.id);
          await completeKey(tx, userId, incomingKey, incoming.id);
        }

        await applyCategories(tx, [transaction, counterpart]);

        return {
          transaction: (await repo.find(userId, out.id)) as TransactionRow,
          counterpart: (await repo.find(userId, incoming.id)) as TransactionRow,
        };
      });
    },

    async update(userId: string, id: string, changes: TransactionChanges): Promise<TransactionRow> {
      return db.transaction(async (tx) => {
        if (changes.categoryId) await lockCategory(tx, userId, changes.categoryId);

        const repo = createTransactionsRepository(tx);

        const { row: before } = await lockWithCounterpart(tx, userId, id);

        const { categoryId, refundOf, merchantName, ...sourceChanges } = changes;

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

        if (refundOf !== undefined) values.refundOfTransactionId = refundOf;

        if (merchantName !== undefined) {
          values.merchantName = merchantName;

          // A purchase whose payee the user has named is no longer unclear.
          if (merchantName && before.merchantFlag === "unclear") values.merchantFlag = "none";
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

          const keptSettlement =
            moneyChanged || currency === wallet.currency ? undefined : before.settlementAmount;

          const amounts = resolveAmounts({
            amount,
            currency,
            walletCurrency: wallet.currency,
            settlementAmount: changes.settlementAmount ?? keptSettlement,
          });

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

          if (
            before.refundOfTransactionId &&
            refundOf === undefined &&
            !new Decimal(amounts.settlementAmount).gt(0)
          ) {
            values.refundOfTransactionId = null;
          }

          values.rateId = null;

          Object.assign(values, amounts, {
            walletId: wallet.id,
            currency,
            settlementCurrency: wallet.currency,
          });

          if (changes.occurredAt) {
            // A row that already lies further ahead can still be edited without moving it.
            if (changes.occurredAt.getTime() !== before.occurredAt.getTime()) {
              await assertNotTooFarAhead(tx, userId, changes.occurredAt);
            }

            values.occurredAt = changes.occurredAt;
          }

          if (changes.description !== undefined) {
            values.description = changes.description;
            values.normalizedDescription = normalizeText(changes.description);
          }
        }

        if (Object.keys(values).length === 0) return before;

        const next = { ...before, ...values } as TransactionRow;

        // A category the user chose must still suit the direction; automatic ones are redone below.
        const directionChanges = kindOf(next) !== kindOf(before);

        if (
          next.categoryId &&
          next.categoryOverridden &&
          (categoryId !== undefined || directionChanges)
        ) {
          assertCategoryFits(
            await lockCategory(tx, userId, next.categoryId),
            kindOf(next),
            next.refundOfTransactionId !== null,
          );
        }

        const moneyDiffers =
          next.settlementCurrency !== before.settlementCurrency ||
          !new Decimal(next.settlementAmount).eq(new Decimal(before.settlementAmount));

        // Links made before these rules existed are left alone until the link or the money changes.
        if (next.refundOfTransactionId && (refundOf !== undefined || moneyDiffers)) {
          await checkRefundLink(repo, userId, next, next.refundOfTransactionId);
        }

        if (moneyDiffers) {
          const refunds = await repo.refundsOf(userId, id);

          if (refunds.length > 0) checkRefundsFit(next, refunds);
        }

        let after = await repo.update(userId, id, values);

        if (moneyDiffers || next.walletId !== before.walletId) {
          await assertBalanceInRange(tx, next.walletId);
        }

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

    async delete(userId: string, id: string): Promise<void> {
      await db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);

        const { row, counterpart } = await lockWithCounterpart(tx, userId, id);

        // The entry of each deletion keeps the link, which is what a restore goes by.
        if (counterpart) await unlinkPair(repo, userId, row, counterpart);

        for (const doomed of counterpart ? [row, counterpart] : [row]) {
          const unlinked = await unlinkRefunds(repo, userId, doomed.id);

          await repo.addAuditEntry({
            userId,
            transactionId: doomed.id,
            action: "delete",
            changes: {
              ...diff(doomed, null),
              ...(unlinked.length > 0
                ? { unlinked_refunds: { from: unlinked.join(","), to: null } }
                : {}),
            },
          });

          await repo.softDelete(userId, doomed.id);
        }
      });
    },

    async restore(
      userId: string,
      id: string,
    ): Promise<{ transaction: TransactionRow; counterpart?: TransactionRow }> {
      return db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);

        const [seen] = await repo.findAnyForUpdate(userId, [id]);

        if (!seen) throw transactionNotFound();

        if (!seen.deletedAt) return { transaction: seen };

        // Bringing back a hold the bank took away would count the money twice.
        if ((await repo.lastDeletion(userId, id))?.["removed_by_bank"]) {
          throw new AppError(
            409,
            "removed_by_bank",
            "The bank no longer lists this hold, so it cannot be restored",
          );
        }

        // The other side of a transfer was deleted together with this one.
        const pairedWith = (await repo.lastDeletion(userId, id))?.["transfer_transaction_id"]?.from;

        const rows = await repo.findAnyForUpdate(userId, pairedWith ? [id, pairedWith] : [id]);

        const restored: TransactionRow[] = [];

        for (const row of rows) {
          if (!row.deletedAt) continue;

          restored.push(await repo.restore(userId, row.id));

          await repo.addAuditEntry({
            userId,
            transactionId: row.id,
            action: "update",
            changes: { deleted_at: { from: row.deletedAt.toISOString(), to: null } },
          });
        }

        for (const walletId of new Set(restored.map((row) => row.walletId))) {
          await assertBalanceInRange(tx, walletId);
        }

        const [first, second] = restored;

        if (first && second) {
          for (const [before, otherId] of [
            [first, second.id],
            [second, first.id],
          ] as const) {
            const after = await repo.update(userId, before.id, { transferTransactionId: otherId });

            await repo.addAuditEntry({
              userId,
              transactionId: before.id,
              action: "update",
              changes: diff(before, after),
            });
          }
        }

        for (const row of restored) {
          // Its own link may no longer hold: the purchase can be gone or refunded by others.
          const purchaseId = row.refundOfTransactionId;

          if (purchaseId && !(await relinkRefund(repo, userId, row, purchaseId))) {
            const after = await repo.update(userId, row.id, { refundOfTransactionId: null });

            await repo.addAuditEntry({
              userId,
              transactionId: row.id,
              action: "update",
              changes: diff(row, after),
            });
          }

          const lost = (await repo.lastDeletion(userId, row.id))?.["unlinked_refunds"]?.from;

          for (const refundId of lost?.split(",") ?? []) {
            const before = await repo.findForUpdate(userId, refundId);

            if (!before || before.refundOfTransactionId) continue;

            if (!(await relinkRefund(repo, userId, before, row.id))) continue;

            const after = await repo.update(userId, refundId, { refundOfTransactionId: row.id });

            await repo.addAuditEntry({
              userId,
              transactionId: refundId,
              action: "update",
              changes: diff(before, after),
            });
          }
        }

        const transaction = (await repo.find(userId, id)) as TransactionRow;

        const otherId = transaction.transferTransactionId;
        const counterpart = otherId ? await repo.find(userId, otherId) : undefined;

        return { transaction, ...(counterpart ? { counterpart } : {}) };
      });
    },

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

        // Neither side is a purchase any more, so nothing can be a refund of it.
        await unlinkRefunds(repo, userId, first.id);
        await unlinkRefunds(repo, userId, second.id);

        return { transaction, counterpart };
      });
    },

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
