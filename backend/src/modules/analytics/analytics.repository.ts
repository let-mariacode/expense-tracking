import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  transactions,
  transactionSplits,
  type TransactionRow,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";

import { shareRefund } from "./analytics.calculations.js";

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

export interface ExpenseCandidate {
  id: string;
  occurredAt: Date;
  currency: string;
  /** Positive: what was spent, less the linked refunds. */
  net: string;
}

export function createAnalyticsRepository(db: Database, options: { pageSize?: number } = {}) {
  const { pageSize = PAGE_SIZE } = options;

  return {
    /**
     * The largest purchases of each currency and day, ordered by the database. One day has one rate
     * per currency, so the largest of the whole range in any display currency are among them,
     * however long the history is.
     */
    async findLargestExpenses(
      userId: string,
      query: Omit<AnalyticsQuery, "excludeTransfers">,
      limit: number,
    ): Promise<ExpenseCandidate[]> {
      const { from, to, timezone, walletId } = query;

      const start = sql`(${from}::date)::timestamp AT TIME ZONE ${timezone}`;
      const end = sql`((${to}::date + 1))::timestamp AT TIME ZONE ${timezone}`;

      const result = (await db.execute(sql`
        WITH spent AS (
          SELECT
            t.id,
            t.occurred_at,
            t.settlement_currency AS currency,
            (t.occurred_at AT TIME ZONE ${timezone})::date AS day,
            -t.settlement_amount - coalesce((
              SELECT sum(r.settlement_amount)
              FROM transactions r
              WHERE r.user_id = t.user_id
                AND r.refund_of_transaction_id = t.id
                AND r.deleted_at IS NULL
                AND r.settlement_amount > 0
                AND r.occurred_at >= ${start}
                AND r.occurred_at < ${end}
            ), 0) AS net
          FROM transactions t
          WHERE t.user_id = ${userId}
            ${walletId ? sql`AND t.wallet_id = ${walletId}` : sql``}
            AND t.deleted_at IS NULL
            AND t.transfer_transaction_id IS NULL
            AND t.settlement_amount < 0
            AND t.occurred_at >= ${start}
            AND t.occurred_at < ${end}
        ), ranked AS (
          SELECT *, row_number() OVER (
            PARTITION BY currency, day ORDER BY net DESC, occurred_at DESC, id
          ) AS place
          FROM spent
          WHERE net > 0
        )
        SELECT id, occurred_at, currency, net::text AS net
        FROM ranked
        WHERE place <= ${limit}
      `)) as unknown as {
        rows: { id: string; occurred_at: string | Date; currency: string; net: string }[];
      };

      return result.rows.map((row) => ({
        id: row.id,
        occurredAt: new Date(row.occurred_at),
        currency: row.currency,
        net: row.net,
      }));
    },

    async findByIds(userId: string, ids: string[]): Promise<TransactionRow[]> {
      if (ids.length === 0) return [];

      return db
        .select()
        .from(transactions)
        .where(and(eq(transactions.userId, userId), inArray(transactions.id, ids)));
    },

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
                purchaseId: transactions.refundOfTransactionId,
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
                    inArray(transactionSplits.transactionId, [
                      ...page.map((row) => row.id),
                      // A refund is divided like its purchase, which may lie outside the range.
                      ...page.flatMap((row) => (row.purchaseId ? [row.purchaseId] : [])),
                    ]),
                  ),
                )
                .orderBy(transactionSplits.transactionId, transactionSplits.position);

              for (const part of found) {
                parts.set(part.transactionId, [...(parts.get(part.transactionId) ?? []), part]);
              }
            }

            for (const { purchaseId, ...row } of page) {
              let own = parts.get(row.id);

              const bought = purchaseId ? parts.get(purchaseId) : undefined;

              if (!own && bought && new Decimal(row.amount).gt(0)) {
                own = shareRefund(row.amount, bought, row.currency).map((share, index) => ({
                  ...share,
                  id: `${row.id}:${index}`,
                }));
              }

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
