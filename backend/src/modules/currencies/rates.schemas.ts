import { z } from "zod";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import type { HistoricalConversion, LiveConversion } from "./rates.service.js";

const unavailableFields = {
  status: z.literal("rate_unavailable"),
  currency: z.string(),
  reason: z
    .enum(["not_published", "provider_unavailable"])
    .describe(
      "not_published: no rate exists for that day or currency; provider_unavailable: the source could not be reached",
    ),
  missing_currencies: z.array(z.string()),
};

/** A transaction amount converted at the NBU rates of the transaction's own day. */
export const historicalConversionSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    amount: z.string(),
    currency: z.string(),
    rate: z.string().describe("Units of the display currency per 1 unit of the original"),
    rate_date: z
      .string()
      .nullable()
      .describe("Kyiv date of the NBU rates used; null when nothing was converted"),
  }),
  z.object(unavailableFields),
]);

/** An amount converted at current rates, with where and when the rates came from. */
export const liveConversionSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    amount: z.string(),
    currency: z.string(),
    rate: z.string(),
    providers: z.array(z.string()),
    as_of: z.iso.datetime().nullable().describe("When the older of the rates used was fetched"),
    stale: z.boolean().describe("True when the sources were down and the last known rate was used"),
  }),
  z.object(unavailableFields),
]);

export type HistoricalConversionResponse = z.infer<typeof historicalConversionSchema>;
export type LiveConversionResponse = z.infer<typeof liveConversionSchema>;

export function toHistoricalConversionResponse(
  value: HistoricalConversion,
): HistoricalConversionResponse {
  if (value.status === "ok") {
    return {
      status: "ok",
      amount: value.amount,
      currency: value.currency,
      rate: value.rate,
      rate_date: value.rateDate,
    };
  }

  return {
    status: "rate_unavailable",
    currency: value.currency,
    reason: value.reason,
    missing_currencies: value.missingCurrencies,
  };
}

export function toLiveConversionResponse(value: LiveConversion): LiveConversionResponse {
  if (value.status === "ok") {
    return {
      status: "ok",
      amount: value.amount,
      currency: value.currency,
      rate: value.rate,
      providers: value.providers,
      as_of: value.asOf,
      stale: value.stale,
    };
  }

  return {
    status: "rate_unavailable",
    currency: value.currency,
    reason: value.reason,
    missing_currencies: value.missingCurrencies,
  };
}

/** `display_currency` query parameter shared by the transaction and wallet lists. */
export const displayCurrencySchema = currencyCodeSchema.describe(
  "Also return amounts converted to this currency",
);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "Must be a real calendar date")
  .refine((value) => value >= "1996-01-01", "The NBU has no rates before 1996");

export const ratesQuerySchema = z.object({
  date: isoDate
    .optional()
    .describe("YYYY-MM-DD: official NBU rates of that day. Omit for current rates."),
  currencies: z
    .string()
    .max(200)
    .transform((value) => value.split(",").map((code) => code.trim().toUpperCase()))
    .pipe(z.array(currencyCodeSchema).min(1).max(50))
    .optional()
    .describe("Comma-separated currency codes. Omit for every currency the source quotes."),
});

export const ratesResponseSchema = z.object({
  base: z.literal("UAH"),
  unit: z.literal("UAH per 1 unit of the currency"),
  mode: z.enum(["historical", "current"]),
  date: z.string().nullable(),
  rates: z.array(
    z.object({
      currency: z.string(),
      rate: z.string(),
      provider: z.enum(["nbu", "monobank"]),
      effective_at: z.string().describe("When the provider says the rate is valid"),
      fetched_at: z.iso.datetime().nullable(),
      stale: z.boolean(),
    }),
  ),
  unavailable: z.array(
    z.object({
      currency: z.string(),
      reason: z.enum(["not_published", "provider_unavailable"]),
    }),
  ),
});
