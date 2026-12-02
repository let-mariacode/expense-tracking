import { sql } from "drizzle-orm";
import {
  char,
  check,
  date,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const RATE_PROVIDERS = ["nbu"] as const;

/**
 * Official National Bank of Ukraine rates, stored permanently per date so
 * historical conversions are reproducible and the NBU is not called twice for
 * the same day (Q9). Live Monobank rates are never stored here: they are only
 * cached in Redis.
 *
 * `rate` is UAH per 1 unit of `currency`. It is not money, so it has its own
 * wider NUMERIC column. Rows are only ever inserted: a stored rate is never
 * updated, because transactions refer to it.
 */
export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider", { enum: RATE_PROVIDERS }).notNull(),
    /** The day the rate was requested for (a Kyiv calendar date). */
    rateDate: date("rate_date", { mode: "string" }).notNull(),
    /** The date the provider says the rate is valid for, as it reported it. */
    effectiveDate: date("effective_date", { mode: "string" }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    rate: numeric("rate", { precision: 24, scale: 12 }).notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("exchange_rates_provider_date_currency_unique").on(t.provider, t.rateDate, t.currency),
    index("exchange_rates_date_idx").on(t.rateDate),
    check("exchange_rates_provider_valid", sql`${t.provider} IN ('nbu')`),
    check(
      "exchange_rates_currency_format",
      sql`${t.currency} ~ '^[A-Z]{3}$' AND ${t.currency} <> 'UAH'`,
    ),
    check("exchange_rates_rate_positive", sql`${t.rate} > 0`),
  ],
);

export type ExchangeRateRow = typeof exchangeRates.$inferSelect;
export type NewExchangeRateRow = typeof exchangeRates.$inferInsert;
