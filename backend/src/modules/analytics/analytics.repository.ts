import { and, eq, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { transactions, transactionSplits } from "../../infrastructure/database/schema/index.js";

export interface AnalyticsRow {
  /** The transaction's id, or the id of one part of a split transaction. */
  id: string;
  occurredAt: Date;
  /** Settlement amount: what the wallet was charged or credited. Signed. */
  amount: string;
  /** The wallet currency. */
  currency: string;
  categoryId: string | null;
  /** True for money back linked to a purchase; `categoryId` is then the purchase's category. */
  refund: boolean;
  /** The transaction's day in the user's time zone, YYYY-MM-DD. */
  localDay: string;
}

export interface AnalyticsQuery {
  /** First and last day, YYYY-MM-DD, inclusive, in `timezone`. */
  from: string;
  to: string;
  timezone: string;
  excludeTransfers: boolean;
}

/** How many rows are read at once: turning a page into objects blocks for about 10 ms. */
const PAGE_SIZE = 5_000;

export function createAnalyticsRepository(db: Database, options: { pageSize?: number } = {}) {
  const { pageSize = PAGE_SIZE } = options;

  return {
    /**
     * The user's live, non-zero transactions of the days `from` to `to` in
     * their time zone. The bounds are instants (start of the first day, start
     * of the day after the last), so the date index on `occurred_at` is used.
     *
     * A long range is read in pages, so that building the rows never holds up
     * other requests for long. All pages come from one snapshot: a change made
     * meanwhile cannot make a row appear twice or go missing.
     */
    async findInRange(userId: string, query: AnalyticsQuery): Promise<AnalyticsRow[]> {
      const { from, to, timezone, excludeTransfers } = query;

      const inRange = and(
        eq(transactions.userId, userId),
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
                // A linked refund is counted in the category of its purchase.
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

            // A split transaction counts through its parts, never as a whole, so
            // the expense is not counted twice. The parts are read in the same snapshot.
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
