import { and, asc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  categories,
  merchantCache,
  merchantRules,
  transactions,
  type MerchantRuleRow,
  type TransactionRow,
} from "../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../shared/errors/app-error.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { createTransactionsRepository } from "../transactions/transactions.repository.js";
import { applyCategories, kindOf, merchantRows, type CategoryChange } from "./apply.js";
import { merchantKey, ruleKey } from "./merchant.js";

const transactionNotFound = () => notFound("transaction_not_found", "Transaction not found");

/** Records category changes the user asked for. */
async function audit(tx: Database, changes: CategoryChange[]): Promise<void> {
  const repo = createTransactionsRepository(tx);

  for (const { before, categoryId } of changes) {
    await repo.addAuditEntry({
      userId: before.userId,
      transactionId: before.id,
      action: "update",
      changes: { category_id: { from: before.categoryId, to: categoryId } },
    });
  }
}

export function createCategorizationService(deps: {
  db: Database;
  /** Asks the worker to run now; without it the next tick does the work. */
  enqueue?: (() => Promise<void>) | undefined;
}) {
  const { db } = deps;

  const wake = () => deps.enqueue?.().catch(() => undefined);

  return {
    listRules(userId: string): Promise<MerchantRuleRow[]> {
      return db
        .select()
        .from(merchantRules)
        .where(eq(merchantRules.userId, userId))
        .orderBy(asc(merchantRules.merchantKey), asc(merchantRules.kind));
    },

    /**
     * A rule typed in by the user: a merchant name and a category. The rule is
     * stored under the first word of the merchant key and applied to the
     * merchant's transactions that were not categorized by hand.
     */
    async createRuleByName(
      userId: string,
      merchant: string,
      categoryId: string,
    ): Promise<{ rule: MerchantRuleRow; updated: number }> {
      const key = ruleKey(merchantKey(merchant));

      if (!key) throw new AppError(400, "no_merchant", "The merchant name has no usable text");

      return db.transaction(async (tx) => {
        const [category] = await tx
          .select()
          .from(categories)
          .where(
            and(
              eq(categories.id, categoryId),
              or(isNull(categories.userId), eq(categories.userId, userId)),
            ),
          )
          .for("share");

        if (!category) throw categoryNotFound();

        const [rule] = await tx
          .insert(merchantRules)
          .values({ userId, merchantKey: key, kind: category.kind, categoryId })
          .onConflictDoUpdate({
            target: [merchantRules.userId, merchantRules.merchantKey, merchantRules.kind],
            set: { categoryId, updatedAt: sql`now()` },
          })
          .returning();

        const changes = await applyCategories(
          tx,
          await merchantRows(tx, userId, key, category.kind),
        );

        await audit(tx, changes);

        return { rule: rule as MerchantRuleRow, updated: changes.length };
      });
    },

    /** Existing transactions keep their categories. */
    async deleteRule(userId: string, id: string): Promise<void> {
      const deleted = await db
        .delete(merchantRules)
        .where(and(eq(merchantRules.userId, userId), eq(merchantRules.id, id)))
        .returning();

      if (deleted.length === 0) throw notFound("merchant_rule_not_found", "Rule not found");
    },

    /**
     * "Always use this category for this merchant": takes both from the given
     * transaction, and applies the rule to the merchant's other transactions
     * that were not categorized by hand.
     */
    async createRule(
      userId: string,
      transactionId: string,
    ): Promise<{ rule: MerchantRuleRow; updated: number }> {
      return db.transaction(async (tx) => {
        const row = await createTransactionsRepository(tx).find(userId, transactionId);

        if (!row) throw transactionNotFound();

        if (!row.categoryId) {
          throw new AppError(409, "no_category", "Choose a category for the transaction first");
        }

        const fullKey = merchantKey(row.description);

        if (!fullKey) throw new AppError(409, "no_merchant", "The transaction names no merchant");

        const key = ruleKey(fullKey);
        const kind = kindOf(row);

        const [category] = await tx
          .select()
          .from(categories)
          .where(eq(categories.id, row.categoryId))
          .for("share");

        if (category?.kind !== kind) {
          throw new AppError(
            409,
            "category_kind_mismatch",
            "The category does not match the direction of the transaction",
          );
        }

        const [rule] = await tx
          .insert(merchantRules)
          .values({ userId, merchantKey: key, kind, categoryId: row.categoryId })
          .onConflictDoUpdate({
            target: [merchantRules.userId, merchantRules.merchantKey, merchantRules.kind],
            set: { categoryId: row.categoryId, updatedAt: sql`now()` },
          })
          .returning();

        // Rows from before categorization existed have no key yet: give them one first.
        const pending = await tx
          .select()
          .from(transactions)
          .where(and(eq(transactions.userId, userId), isNull(transactions.merchantKey)));

        const changedNow = await applyCategories(tx, pending);
        const changed = await applyCategories(tx, await merchantRows(tx, userId, key, kind));

        const changes = [
          ...changedNow.filter(({ before }) => {
            const other = merchantKey(before.description);

            return other === key || other.startsWith(`${key} `);
          }),
          ...changed,
        ];

        await audit(tx, changes);

        return { rule: rule as MerchantRuleRow, updated: changes.length };
      });
    },

    /**
     * Drops the manual choice and the cached model answer of one transaction
     * and categorizes it again.
     */
    async reclassify(userId: string, transactionId: string): Promise<TransactionRow> {
      const row = await db.transaction(async (tx) => {
        const repo = createTransactionsRepository(tx);
        const before = await repo.findForUpdate(userId, transactionId);

        if (!before) throw transactionNotFound();

        await tx
          .delete(merchantCache)
          .where(
            and(
              eq(merchantCache.userId, userId),
              eq(merchantCache.merchantKey, merchantKey(before.description)),
              eq(merchantCache.kind, kindOf(before)),
            ),
          );

        const released = await repo.update(userId, transactionId, { categoryOverridden: false });

        await audit(tx, await applyCategories(tx, [released]));

        return (await repo.find(userId, transactionId)) as TransactionRow;
      });

      await wake();

      return row;
    },

    /** Re-runs the layers over a selection. Categories chosen by hand are left alone. */
    async reclassifyMany(
      userId: string,
      filter: { walletId?: string | undefined; from?: Date | undefined; to?: Date | undefined },
    ): Promise<{ updated: number }> {
      const updated = await db.transaction(async (tx) => {
        const rows = await tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.userId, userId),
              isNull(transactions.deletedAt),
              eq(transactions.categoryOverridden, false),
              filter.walletId ? eq(transactions.walletId, filter.walletId) : undefined,
              filter.from ? gte(transactions.occurredAt, filter.from) : undefined,
              filter.to ? lt(transactions.occurredAt, filter.to) : undefined,
            ),
          )
          .for("update");

        const changes = await applyCategories(tx, rows);

        await audit(tx, changes);

        return changes.length;
      });

      await wake();

      return { updated };
    },
  };
}

export type CategorizationService = ReturnType<typeof createCategorizationService>;
