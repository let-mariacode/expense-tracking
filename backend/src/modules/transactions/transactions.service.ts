import type { Database } from "../../infrastructure/database/client.js";
import type {
  AuditChanges,
  TransactionRow,
  WalletRow,
} from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { createCategoriesRepository } from "../categories/categories.repository.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";
import { resolveAmounts } from "./amounts.js";
import { decodeCursor, encodeCursor } from "./cursor.js";
import {
  createTransactionsRepository,
  type TransactionFilters,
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

        return row;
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
        const before = await repo.findForUpdate(userId, id);

        if (!before) throw transactionNotFound();

        const { categoryId, ...sourceChanges } = changes;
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

        const after = await repo.update(userId, id, values);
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
        const row = await repo.findForUpdate(userId, id);

        if (!row) throw transactionNotFound();

        await repo.addAuditEntry({
          userId,
          transactionId: id,
          action: "delete",
          changes: diff(row, null),
        });

        if (row.source === "manual") await repo.hardDelete(userId, id);
        else await repo.softDelete(userId, id);
      });
    },
  };
}

export type TransactionsService = ReturnType<typeof createTransactionsService>;
