import { and, eq, gte, isNull, lt, ne, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";

export interface AnalyticsRow {
  id: string;
  occurredAt: Date;
  /** Settlement amount: what the wallet was charged or credited. Signed. */
  amount: string;
  /** The wallet currency. */
  currency: string;
  categoryId: string | null;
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
                categoryId: transactions.categoryId,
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

            for (const row of page) rows.push(row);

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
