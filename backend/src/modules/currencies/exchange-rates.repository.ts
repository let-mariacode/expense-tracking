import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { exchangeRates, type ExchangeRateRow } from "../../infrastructure/database/schema/index.js";
import type { ProviderRate } from "./rates.types.js";

/** Rates are stored by the Kyiv calendar date, the NBU's own. */
export const RATE_TIME_ZONE = "Europe/Kyiv";

// Built once: creating a formatter costs far more than using it, and reports
// ask for the day of every transaction. The en-CA locale formats as YYYY-MM-DD.
const kyivDayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: RATE_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD of an instant in Kyiv. */
export function kyivDate(instant: Date): string {
  return kyivDayFormat.format(instant);
}

export function createExchangeRatesRepository(db: Database) {
  return {
    findByDate(date: string, currencies?: readonly string[]): Promise<ExchangeRateRow[]> {
      return db
        .select()
        .from(exchangeRates)
        .where(
          and(
            eq(exchangeRates.provider, "nbu"),
            eq(exchangeRates.rateDate, date),
            currencies ? inArray(exchangeRates.currency, [...currencies]) : undefined,
          ),
        );
    },

    /** The stored rates of many days at once, so a whole range is converted with one query. */
    async findByDates(
      dates: readonly string[],
      currencies: readonly string[],
    ): Promise<ExchangeRateRow[]> {
      if (dates.length === 0 || currencies.length === 0) return [];

      return db
        .select()
        .from(exchangeRates)
        .where(
          and(
            eq(exchangeRates.provider, "nbu"),
            inArray(exchangeRates.rateDate, [...dates]),
            inArray(exchangeRates.currency, [...currencies]),
          ),
        );
    },

    /**
     * For each currency, the stored rate of the nearest other day: the closest
     * earlier one, or the closest later one when nothing earlier is stored.
     */
    async neighbours(
      date: string,
      currencies: readonly string[],
    ): Promise<Map<string, { rate: string; date: string }>> {
      const found = new Map<string, { rate: string; date: string }>();

      if (currencies.length === 0) return found;

      const query = (side: "before" | "after") =>
        db
          .selectDistinctOn([exchangeRates.currency], {
            currency: exchangeRates.currency,
            rate: exchangeRates.rate,
            date: exchangeRates.rateDate,
          })
          .from(exchangeRates)
          .where(
            and(
              eq(exchangeRates.provider, "nbu"),
              inArray(exchangeRates.currency, [...currencies]),
              side === "before"
                ? lt(exchangeRates.rateDate, date)
                : gt(exchangeRates.rateDate, date),
            ),
          )
          .orderBy(
            exchangeRates.currency,
            side === "before" ? desc(exchangeRates.rateDate) : exchangeRates.rateDate,
          );

      for (const row of await query("after")) found.set(row.currency, row);
      for (const row of await query("before")) found.set(row.currency, row);

      return found;
    },

    /**
     * Stores a day's NBU rates. A stored rate is never replaced (transactions
     * refer to it), so a second fetch of the same day changes nothing.
     */
    async insertDay(date: string, rates: readonly ProviderRate[]): Promise<void> {
      if (rates.length === 0) return;

      await db
        .insert(exchangeRates)
        .values(
          rates.map((item) => ({
            provider: "nbu" as const,
            rateDate: date,
            effectiveDate: item.effectiveAt.toISOString().slice(0, 10),
            currency: item.currency,
            rate: item.rate,
          })),
        )
        .onConflictDoNothing();
    },

    /** Kyiv dates of past transactions in a foreign currency for which no NBU rate of that day is stored at all. */
    async datesMissingRates(limit: number): Promise<string[]> {
      const result = (await db.execute(sql`
        SELECT DISTINCT d FROM (
          SELECT (t.occurred_at AT TIME ZONE ${RATE_TIME_ZONE})::date::text AS d
          FROM transactions t
          WHERE t.rate_id IS NULL
            AND t.settlement_currency <> 'UAH'
            AND t.occurred_at < now()
        ) days
        WHERE NOT EXISTS (
          SELECT 1 FROM exchange_rates r WHERE r.provider = 'nbu' AND r.rate_date::text = days.d
        )
        ORDER BY d DESC
        LIMIT ${limit}
      `)) as unknown as { rows: { d: string }[] };

      return result.rows.map((row) => row.d);
    },

    /** Points every unlinked transaction at the stored rate of its currency and day. Returns how many. */
    async linkTransactions(): Promise<number> {
      const result = (await db.execute(sql`
        UPDATE transactions t
        SET rate_id = r.id
        FROM exchange_rates r
        WHERE t.rate_id IS NULL
          AND t.settlement_currency <> 'UAH'
          AND r.provider = 'nbu'
          AND r.currency = t.settlement_currency
          AND r.rate_date = (t.occurred_at AT TIME ZONE ${RATE_TIME_ZONE})::date
        RETURNING t.id
      `)) as unknown as { rows: unknown[] };

      return result.rows.length;
    },
  };
}

export type ExchangeRatesRepository = ReturnType<typeof createExchangeRatesRepository>;
