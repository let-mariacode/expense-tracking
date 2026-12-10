import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  transactionAuditLog,
  transactionSplits,
  type NewTransactionSplitRow,
  type TransactionSplitRow,
} from "../../infrastructure/database/schema/index.js";

/** Every method takes the owner's id: there is no unscoped lookup. */
export function createSplitsRepository(db: Database) {
  return {
    /** The parts of one transaction, in the order the user arranged them. */
    forTransaction(userId: string, transactionId: string): Promise<TransactionSplitRow[]> {
      return db
        .select()
        .from(transactionSplits)
        .where(
          and(
            eq(transactionSplits.userId, userId),
            eq(transactionSplits.transactionId, transactionId),
          ),
        )
        .orderBy(asc(transactionSplits.position));
    },

    /** The parts of several transactions, grouped by transaction id. */
    async forTransactions(
      userId: string,
      transactionIds: string[],
    ): Promise<Map<string, TransactionSplitRow[]>> {
      const grouped = new Map<string, TransactionSplitRow[]>();

      if (transactionIds.length === 0) return grouped;

      const rows = await db
        .select()
        .from(transactionSplits)
        .where(
          and(
            eq(transactionSplits.userId, userId),
            inArray(transactionSplits.transactionId, transactionIds),
          ),
        )
        .orderBy(asc(transactionSplits.transactionId), asc(transactionSplits.position));

      for (const row of rows) {
        grouped.set(row.transactionId, [...(grouped.get(row.transactionId) ?? []), row]);
      }

      return grouped;
    },

    async deleteFor(userId: string, transactionId: string): Promise<void> {
      await db
        .delete(transactionSplits)
        .where(
          and(
            eq(transactionSplits.userId, userId),
            eq(transactionSplits.transactionId, transactionId),
          ),
        );
    },

    async insertMany(rows: NewTransactionSplitRow[]): Promise<TransactionSplitRow[]> {
      return db.insert(transactionSplits).values(rows).returning();
    },

    /**
     * Before a category is deleted: parts in it become uncategorized, and the
     * transaction they belong to gets an audit entry saying so.
     */
    async auditCategoryRemoval(userId: string, categoryId: string): Promise<void> {
      await db.execute(sql`
        INSERT INTO ${transactionAuditLog} (user_id, transaction_id, action, changes)
        SELECT DISTINCT user_id, transaction_id, 'update',
          jsonb_build_object('splits', jsonb_build_object('from', 'a part in category ' || ${categoryId}::text, 'to', 'the part is uncategorized'))
        FROM ${transactionSplits}
        WHERE user_id = ${userId} AND category_id = ${categoryId}
      `);
    },
  };
}

export type SplitsRepository = ReturnType<typeof createSplitsRepository>;
