import { and, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  transactionAuditLog,
  transactionSplits,
  transactions,
  type AuditChanges,
  type NewTransactionRow,
  type TransactionRow,
} from "../../infrastructure/database/schema/index.js";

import type { Cursor } from "./cursor.js";
import { createSplitsRepository } from "./splits.repository.js";

export interface TransactionFilters {
  walletId?: string | undefined;
  categoryId?: string | null | undefined;
  type?: "income" | "expense" | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  search?: string | undefined;
  transfer?: "linked" | "unlinked" | undefined;
  flag?: "flagged" | "online_store" | "unclear" | undefined;
  split?: "split" | "unsplit" | undefined;
}

const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, "\\$&")}%`;

function filterConditions(filters: TransactionFilters) {
  const { walletId, categoryId, type, from, to, search, transfer, flag, split } = filters;

  const hasParts = sql`EXISTS (SELECT 1 FROM ${transactionSplits} WHERE ${transactionSplits.transactionId} = ${transactions.id})`;

  return [
    walletId === undefined ? undefined : eq(transactions.walletId, walletId),
    categoryId === undefined
      ? undefined
      : categoryId === null
        ? isNull(transactions.categoryId)
        : eq(transactions.categoryId, categoryId),
    type === "income" ? gt(transactions.settlementAmount, "0") : undefined,
    type === "expense" ? lt(transactions.settlementAmount, "0") : undefined,
    from ? gte(transactions.occurredAt, from) : undefined,
    to ? lt(transactions.occurredAt, to) : undefined,
    transfer === "linked" ? isNotNull(transactions.transferTransactionId) : undefined,
    transfer === "unlinked" ? isNull(transactions.transferTransactionId) : undefined,
    flag === "flagged"
      ? inArray(transactions.merchantFlag, ["online_store", "unclear"])
      : undefined,
    flag === "online_store" || flag === "unclear" ? eq(transactions.merchantFlag, flag) : undefined,
    split === "split" ? hasParts : undefined,
    split === "unsplit" ? sql`NOT ${hasParts}` : undefined,
    search
      ? or(
          sql`${transactions.normalizedDescription} LIKE ${likePattern(search)}`,
          sql`lower(${transactions.merchantName}) LIKE ${likePattern(search)}`,
        )
      : undefined,
  ];
}

const owned = (userId: string, id: string) =>
  and(eq(transactions.userId, userId), eq(transactions.id, id));

export function createTransactionsRepository(db: Database) {
  return {
    list(
      userId: string,
      filters: TransactionFilters,
      page: { limit: number; after?: Cursor | undefined },
    ): Promise<TransactionRow[]> {
      const after = page.after
        ? sql`(${transactions.occurredAt}, ${transactions.id}) < (${page.after.occurredAt}::timestamptz, ${page.after.id}::uuid)`
        : undefined;

      return db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            isNull(transactions.deletedAt),
            ...filterConditions(filters),
            after,
          ),
        )
        .orderBy(desc(transactions.occurredAt), desc(transactions.id))
        .limit(page.limit);
    },

    async find(userId: string, id: string): Promise<TransactionRow | undefined> {
      const [row] = await db
        .select()
        .from(transactions)
        .where(and(owned(userId, id), isNull(transactions.deletedAt)))
        .limit(1);

      return row;
    },

    async findForUpdate(userId: string, id: string): Promise<TransactionRow | undefined> {
      const [row] = await db
        .select()
        .from(transactions)
        .where(and(owned(userId, id), isNull(transactions.deletedAt)))
        .limit(1)
        .for("update");

      return row;
    },

    findManyForUpdate(userId: string, ids: string[]): Promise<TransactionRow[]> {
      return db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            inArray(transactions.id, ids),
            isNull(transactions.deletedAt),
          ),
        )
        .orderBy(transactions.id)
        .for("update");
    },

    /** The live refunds that give money back for a purchase. */
    refundsOf(userId: string, purchaseId: string): Promise<TransactionRow[]> {
      return db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.refundOfTransactionId, purchaseId),
            isNull(transactions.deletedAt),
          ),
        );
    },

    async insert(values: NewTransactionRow): Promise<TransactionRow> {
      const [row] = await db.insert(transactions).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    async update(
      userId: string,
      id: string,
      values: Partial<NewTransactionRow>,
    ): Promise<TransactionRow> {
      const [row] = await db
        .update(transactions)
        .set({ ...values, updatedAt: sql`now()` })
        .where(owned(userId, id))
        .returning();

      if (!row) throw new Error("Update returned no row");

      return row;
    },

    async softDelete(userId: string, id: string): Promise<void> {
      await db
        .update(transactions)
        .set({ deletedAt: sql`now()`, updatedAt: sql`now()` })
        .where(owned(userId, id));
    },

    async restore(userId: string, id: string): Promise<TransactionRow> {
      const [row] = await db
        .update(transactions)
        .set({ deletedAt: null, updatedAt: sql`now()` })
        .where(owned(userId, id))
        .returning();

      if (!row) throw new Error("Update returned no row");

      return row;
    },

    /** The rows themselves, deleted ones included, locked in a stable order. */
    findAnyForUpdate(userId: string, ids: string[]): Promise<TransactionRow[]> {
      return db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), inArray(transactions.id, ids)))
        .orderBy(transactions.id)
        .for("update");
    },

    /** What the latest deletion of a row recorded. */
    async lastDeletion(userId: string, id: string): Promise<AuditChanges | undefined> {
      const [entry] = await db
        .select({ changes: transactionAuditLog.changes })
        .from(transactionAuditLog)
        .where(
          and(
            eq(transactionAuditLog.userId, userId),
            eq(transactionAuditLog.transactionId, id),
            eq(transactionAuditLog.action, "delete"),
          ),
        )
        .orderBy(desc(transactionAuditLog.createdAt))
        .limit(1);

      return entry?.changes;
    },

    async clearCategory(userId: string, categoryId: string): Promise<void> {
      await createSplitsRepository(db).auditCategoryRemoval(userId, categoryId);

      await db.execute(sql`
        INSERT INTO ${transactionAuditLog} (user_id, transaction_id, action, changes)
        SELECT user_id, id, 'update',
          jsonb_build_object('category_id', jsonb_build_object('from', category_id::text, 'to', NULL))
        FROM ${transactions}
        WHERE user_id = ${userId} AND category_id = ${categoryId}
      `);

      await db
        .update(transactions)
        .set({
          categoryId: null,
          categorySource: null,
          categoryOverridden: false,
          updatedAt: sql`now()`,
        })
        .where(and(eq(transactions.userId, userId), eq(transactions.categoryId, categoryId)));
    },

    async addAuditEntry(entry: {
      userId: string;
      transactionId: string;
      action: "create" | "update" | "delete";
      changes: AuditChanges;
    }): Promise<void> {
      await db.insert(transactionAuditLog).values(entry);
    },
  };
}

export type TransactionsRepository = ReturnType<typeof createTransactionsRepository>;
