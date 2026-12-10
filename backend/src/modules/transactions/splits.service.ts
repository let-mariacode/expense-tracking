import type { Database } from "../../infrastructure/database/client.js";
import type {
  TransactionRow,
  TransactionSplitRow,
} from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, notFound } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { hasValidMinorUnits, serializeMoney } from "../../shared/money/money.js";
import { createCategoriesRepository } from "../categories/categories.repository.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { createSplitsRepository } from "./splits.repository.js";
import { createTransactionsRepository } from "./transactions.repository.js";

export interface SplitInput {
  /** Signed like the transaction, in its settlement currency. */
  amount: string;
  categoryId?: string | null | undefined;
  note: string;
}

export const MIN_SPLIT_PARTS = 2;

export const MAX_SPLIT_PARTS = 20;

const transactionNotFound = () => notFound("transaction_not_found", "Transaction not found");

/** The parts as one audit value; null when there are none. */
function describe(parts: readonly TransactionSplitRow[], currency: string): string | null {
  if (parts.length === 0) return null;

  return JSON.stringify(
    parts.map((part) => ({
      amount: serializeMoney(new Decimal(part.amount), currency),
      category_id: part.categoryId,
      note: part.note,
    })),
  );
}

/** What the parts add up to; zero when there are none. */
export function sumOf(parts: readonly { amount: string }[]): Decimal {
  return parts.reduce((sum, part) => sum.plus(new Decimal(part.amount)), new Decimal(0));
}

/**
 * Splitting one purchase into parts (Phase 7, Q22).
 *
 * - The parts must cover the whole settlement amount, with the sign of the
 *   source. The editor shows the running remainder and, when the user leaves
 *   one, sends it as one more part in the original category: the remainder
 *   "stays" there.
 * - The source transaction is never changed; analytics count the parts instead.
 * - Saving parts again replaces them all; every change is audited.
 * - A refund is a separate transaction (positive amount), not part of a split.
 */
export function createSplitsService(deps: { db: Database }) {
  const { db } = deps;

  return {
    async list(
      userId: string,
      transactionId: string,
    ): Promise<{ currency: string; parts: TransactionSplitRow[] }> {
      const row = await createTransactionsRepository(db).find(userId, transactionId);

      if (!row) throw transactionNotFound();

      return {
        currency: row.settlementCurrency,
        parts: await createSplitsRepository(db).forTransaction(userId, transactionId),
      };
    },

    /** The parts of several transactions at once, for listings. */
    forTransactions(userId: string, transactionIds: string[]) {
      return createSplitsRepository(db).forTransactions(userId, transactionIds);
    },

    async replace(
      userId: string,
      transactionId: string,
      parts: SplitInput[],
    ): Promise<{ transaction: TransactionRow; splits: TransactionSplitRow[] }> {
      if (parts.length < MIN_SPLIT_PARTS || parts.length > MAX_SPLIT_PARTS) {
        throw invalidField("splits", `A split has ${MIN_SPLIT_PARTS} to ${MAX_SPLIT_PARTS} parts`);
      }

      return db.transaction(async (tx) => {
        // Categories first, then the transaction: the order deleting a category uses.
        const categoryIds = [
          ...new Set(parts.flatMap((part) => (part.categoryId ? [part.categoryId] : []))),
        ].toSorted();

        for (const categoryId of categoryIds) {
          const category = await createCategoriesRepository(tx).findVisible(
            userId,
            categoryId,
            "share",
          );

          if (!category) throw categoryNotFound();
        }

        const transactions = createTransactionsRepository(tx);
        const splits = createSplitsRepository(tx);
        const row = await transactions.findForUpdate(userId, transactionId);

        if (!row) throw transactionNotFound();

        if (row.transferTransactionId) {
          throw new AppError(
            409,
            "transaction_is_transfer",
            "A transfer cannot be split: unmark the transfer first",
          );
        }

        const total = new Decimal(row.settlementAmount);

        for (const [index, part] of parts.entries()) {
          const amount = new Decimal(part.amount);
          const field = `splits.${index}.amount`;

          if (amount.isZero()) throw invalidField(field, "A part must not be zero");

          if (amount.isNegative() !== total.isNegative()) {
            throw invalidField(field, "A part must have the same sign as the transaction");
          }

          if (!hasValidMinorUnits(amount, row.settlementCurrency)) {
            throw invalidField(field, `Too many decimal places for ${row.settlementCurrency}`);
          }
        }

        const sum = sumOf(parts);

        if (!sum.eq(total)) {
          throw new AppError(
            400,
            "split_sum_mismatch",
            `The parts add up to ${serializeMoney(sum, row.settlementCurrency)}, ` +
              `the transaction is ${serializeMoney(total, row.settlementCurrency)}`,
          );
        }

        const before = await splits.forTransaction(userId, transactionId);

        await splits.deleteFor(userId, transactionId);

        const saved = await splits.insertMany(
          parts.map((part, position) => ({
            userId,
            transactionId,
            position,
            amount: serializeMoney(new Decimal(part.amount), row.settlementCurrency),
            categoryId: part.categoryId ?? null,
            note: part.note,
          })),
        );

        const from = describe(before, row.settlementCurrency);
        const to = describe(saved, row.settlementCurrency);

        if (from !== to) {
          await transactions.addAuditEntry({
            userId,
            transactionId,
            action: "update",
            changes: { splits: { from, to } },
          });
        }

        return { transaction: row, splits: saved };
      });
    },

    /** Back to one undivided purchase. Does nothing when there is no split. */
    async remove(userId: string, transactionId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const transactions = createTransactionsRepository(tx);
        const splits = createSplitsRepository(tx);
        const row = await transactions.findForUpdate(userId, transactionId);

        if (!row) throw transactionNotFound();

        const before = await splits.forTransaction(userId, transactionId);

        if (before.length === 0) return;

        await splits.deleteFor(userId, transactionId);

        await transactions.addAuditEntry({
          userId,
          transactionId,
          action: "update",
          changes: { splits: { from: describe(before, row.settlementCurrency), to: null } },
        });
      });
    },
  };
}

export type SplitsService = ReturnType<typeof createSplitsService>;
