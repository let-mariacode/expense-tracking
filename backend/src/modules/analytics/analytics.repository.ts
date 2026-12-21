import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import { transactions, transactionSplits } from "../../infrastructure/database/schema/index.js";

export interface AnalyticsRow {
  id: string;
  occurredAt: Date;
  amount: string;
  currency: string;
  categoryId: string | null;
  refund: boolean;
  localDay: string;
}

export interface AnalyticsQuery {
  from: string;
  to: string;
  timezone: string;
  excludeTransfers: boolean;
  walletId?: string | undefined;
}

const PAGE_SIZE = 5_000;

export function createAnalyticsRepository(db: Database, options: { pageSize?: number } = {}) {
  const { pageSize = PAGE_SIZE } = options;

  return {
    async findInRange(userId: string, query: AnalyticsQuery): Promise<AnalyticsRow[]> {
      const { from, to, timezone, excludeTransfers, walletId } = query;

      const inRange = and(
        eq(transactions.userId, userId),
        walletId ? eq(transactions.walletId, walletId) : undefined,
        isNull(transactions.deletedAt),
        ne(transactions.settlementAmount, "0"),
        gte(transactions.occurredAt, sql`(${from}::date)::timestamp AT TIME ZONE ${timezone}`),
        lt(transactions.occurredAt, sql`((${to}::date + 1))::timestamp AT TIME ZONE ${timezone}`),
        excludeTransfers ? isNull(transactions.transferTransactionId) : undefined,
      );

      return db.transaction(
        async (tx) => {
          const rows: AnalyticsRow[] = [];

          let last: AnalyticsRow | undefined;

          for (;;) {
            const page = await tx
              .select({
                id: transactions.id,
                occurredAt: transactions.occurredAt,
                amount: transactions.settlementAmount,
                currency: transactions.settlementCurrency,
                categoryId: sql<
                  string | null
                >`coalesce((select p.category_id from transactions p where p.id = transactions.refund_of_transaction_id), ${transactions.categoryId})`,
                refund: sql<boolean>`${transactions.refundOfTransactionId} is not null`,
                localDay: sql<string>`((${transactions.occurredAt} AT TIME ZONE ${timezone})::date)::text`,
              })
              .from(transactions)
              .where(
                and(
                  inRange,
                  last
                    ? sql`(${transactions.occurredAt}, ${transactions.id}) > (${last.occurredAt.toISOString()}::timestamptz, ${last.id}::uuid)`
                    : undefined,
                ),
              )
              .orderBy(transactions.occurredAt, transactions.id)
              .limit(pageSize);

            const parts = new Map<
              string,
              { id: string; amount: string; categoryId: string | null }[]
            >();

            if (page.length > 0) {
              const found = await tx
                .select({
                  id: transactionSplits.id,
                  transactionId: transactionSplits.transactionId,
                  amount: transactionSplits.amount,
                  categoryId: transactionSplits.categoryId,
                })
                .from(transactionSplits)
                .where(
                  and(
                    eq(transactionSplits.userId, userId),
                    inArray(
                      transactionSplits.transactionId,
                      page.map((row) => row.id),
                    ),
                  ),
                )
                .orderBy(transactionSplits.transactionId, transactionSplits.position);

              for (const part of found) {
                parts.set(part.transactionId, [...(parts.get(part.transactionId) ?? []), part]);
              }
            }

            for (const row of page) {
              const own = parts.get(row.id);

              if (!own) {
                rows.push(row);

                continue;
              }

              for (const part of own) {
                rows.push({
                  ...row,
                  id: part.id,
                  amount: part.amount,
                  categoryId: part.categoryId,
                });
              }
            }

            if (page.length < pageSize) return rows;

            last = page.at(-1);
          }
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    },
  };
}

export type AnalyticsRepository = ReturnType<typeof createAnalyticsRepository>;
