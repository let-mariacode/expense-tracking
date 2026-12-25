import { z } from "zod";

import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { transactionResponseSchema } from "../transactions/transactions.schemas.js";

import type { AnalyticsService } from "./analytics.service.js";

export const MAX_RANGE_DAYS = 1830;

export const MAX_DAILY_RANGE_DAYS = 366;

const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be a date like 2026-12-31")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
  }, "Must be a real calendar date")
  .refine(
    (value) => value >= "1900-01-01" && value <= "2100-12-31",
    "Must be between 1900 and 2100",
  );

const daysBetween = (from: string, to: string) =>
  (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;

const booleanFlag = z
  .enum(["true", "false"])
  .transform((value) => value === "true")
  .default(false);

const rangeFields = {
  date_from: calendarDate.describe("First day, inclusive, in the user's time zone (YYYY-MM-DD)"),
  date_to: calendarDate.describe("Last day, inclusive, in the user's time zone (YYYY-MM-DD)"),
  display_currency: currencyCodeSchema
    .optional()
    .describe("Currency of every amount in the answer. Defaults to the user's base currency."),
  wallet_id: z.uuid().optional().describe("Count only the transactions of this wallet"),
  exclude_transfers: booleanFlag.describe(
    "Leave out transactions marked as internal transfers between the user's wallets",
  ),
};

type RangeQuery = { date_from: string; date_to: string };

function checkRange(query: RangeQuery, context: z.RefinementCtx, maxDays: number, what: string) {
  if (query.date_from > query.date_to) {
    context.addIssue({
      code: "custom",
      path: ["date_to"],
      message: "Must not be before date_from",
    });

    return;
  }

  if (daysBetween(query.date_from, query.date_to) > maxDays) {
    context.addIssue({
      code: "custom",
      path: ["date_to"],
      message: `${what} is at most ${maxDays} days`,
    });
  }
}

export const summaryQuerySchema = z
  .strictObject(rangeFields)
  .superRefine((query, context) => checkRange(query, context, MAX_RANGE_DAYS, "The range"));

export const trendsQuerySchema = z
  .strictObject({
    ...rangeFields,
    interval: z.enum(["day", "month"]).default("day"),
  })
  .superRefine((query, context) => {
    if (query.interval === "day") {
      checkRange(query, context, MAX_DAILY_RANGE_DAYS, "A range with one point per day");
    } else checkRange(query, context, MAX_RANGE_DAYS, "The range");
  });

export const topExpensesQuerySchema = z
  .strictObject({
    date_from: rangeFields.date_from,
    date_to: rangeFields.date_to,
    display_currency: rangeFields.display_currency,
    wallet_id: rangeFields.wallet_id,
    limit: z.coerce.number().int().min(1).max(20).default(5),
  })
  .superRefine((query, context) => checkRange(query, context, MAX_RANGE_DAYS, "The range"));

export const topExpensesResponseSchema = z.object({
  display_currency: z.string(),
  expenses: z
    .array(
      z.object({
        transaction: transactionResponseSchema,
        amount: z
          .string()
          .describe("Positive, in the display currency, less the linked refunds of the range"),
      }),
    )
    .describe("Largest first"),
});

const unconvertedSchema = z.object({
  count: z.number().int(),
  by_currency: z.array(
    z.object({
      currency: z.string().describe("The wallet currency of the transactions left out"),
      count: z.number().int(),
      reason: z.enum(["not_published", "provider_unavailable"]),
    }),
  ),
});

const categoryTotalSchema = z.object({
  category_id: z.uuid().nullable().describe("null: transactions without a category"),
  total: z.string().describe("Positive, in the display currency"),
  percentage: z
    .string()
    .describe(
      "Share of the categories of its kind that have a positive total, 2 decimal places. " +
        '"0.00" for a total of zero or below, which refunds of earlier purchases can cause.',
    ),
  count: z.number().int(),
});

const common = {
  from: z.string(),
  to: z.string(),
  timezone: z.string().describe("The time zone that decided which day each transaction is on"),
  display_currency: z.string(),
  exclude_transfers: z.boolean(),
  unconverted: unconvertedSchema.describe(
    "Transactions with no NBU rate for their day. They are left out of all totals; when count is above 0 the totals are incomplete.",
  ),
};

export const summaryResponseSchema = z.object({
  ...common,
  total_expenses: z.string().describe("Positive: money out, in the display currency"),
  total_income: z.string(),
  net: z.string().describe("Income minus expenses; negative when more was spent than received"),
  expense_count: z.number().int(),
  income_count: z.number().int(),
  expense_categories: z.array(categoryTotalSchema).describe("Largest first"),
  income_categories: z.array(categoryTotalSchema).describe("Largest first"),
});

export const trendsResponseSchema = z.object({
  ...common,
  interval: z.enum(["day", "month"]),
  series: z.array(
    z.object({
      period: z.string().describe("YYYY-MM-DD for days, YYYY-MM for months"),
      expenses: z.string(),
      income: z.string(),
      net: z.string(),
    }),
  ),
});

type Unconverted = Awaited<ReturnType<AnalyticsService["summary"]>>["unconverted"];

export const toUnconvertedResponse = (value: Unconverted) => ({
  count: value.count,
  by_currency: value.byCurrency,
});
