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

export const exchangeRates = pgTable(
  "exchange_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider", { enum: RATE_PROVIDERS }).notNull(),
    rateDate: date("rate_date", { mode: "string" }).notNull(),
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
