import { z } from "zod";

/**
 * Response shapes of the backend (docs/auth.md, docs/phase-0-foundations.md).
 * Every response is validated before use: API data is untrusted input.
 */
export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  base_currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().min(1),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export type User = z.infer<typeof userSchema>;

export const tokensSchema = z.object({
  token_type: z.literal("Bearer"),
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token_expires_at: z.iso.datetime(),
});

export const authResponseSchema = z.object({ user: userSchema, tokens: tokensSchema });

export type AuthResponse = z.infer<typeof authResponseSchema>;

export const refreshResponseSchema = z.object({ tokens: tokensSchema });

export const currenciesResponseSchema = z.object({
  currencies: z.array(z.object({ code: z.string(), minor_units: z.number().int() })),
});

export type Currency = z.infer<typeof currenciesResponseSchema>["currencies"][number];

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export type ErrorDetail = { path: string; message: string };

const decimalString = z.string().regex(/^-?\d+(\.\d+)?$/);

const currencyCode = z.string().regex(/^[A-Z]{3}$/);

export const walletTypeSchema = z.enum(["bank_card", "cash", "ewallet"]);

export type WalletType = z.infer<typeof walletTypeSchema>;

const unavailableConversion = z.object({
  status: z.literal("rate_unavailable"),
  currency: currencyCode,
  reason: z.enum(["not_published", "provider_unavailable"]),
  missing_currencies: z.array(z.string()),
});

/** An amount at the NBU rates of its own day (transactions). */
export const historicalConversionSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    amount: decimalString,
    currency: currencyCode,
    rate: decimalString,
    rate_date: z.string().nullable(),
  }),
  unavailableConversion,
]);

/** An amount at current rates (wallet balances). */
export const liveConversionSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    amount: decimalString,
    currency: currencyCode,
    rate: decimalString,
    providers: z.array(z.string()),
    as_of: z.iso.datetime().nullable(),
    stale: z.boolean(),
  }),
  unavailableConversion,
]);

export type HistoricalConversion = z.infer<typeof historicalConversionSchema>;
export type LiveConversion = z.infer<typeof liveConversionSchema>;

export const walletSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: walletTypeSchema,
  currency: currencyCode,
  initial_balance: decimalString,
  balance: decimalString,
  source: z.enum(["manual", "monobank"]),
  archived: z.boolean(),
  converted_balance: liveConversionSchema.optional(),
});

export type Wallet = z.infer<typeof walletSchema>;

export const walletListSchema = z.object({ wallets: z.array(walletSchema) });

export const categoryKindSchema = z.enum(["income", "expense"]);

export type CategoryKind = z.infer<typeof categoryKindSchema>;

export const categorySchema = z.object({
  id: z.string(),
  kind: categoryKindSchema,
  is_system: z.boolean(),
  slug: z.string().nullable(),
  name: z.string().nullable(),
});

export type Category = z.infer<typeof categorySchema>;

export const categoryListSchema = z.object({ categories: z.array(categorySchema) });

export const transactionSchema = z.object({
  id: z.string(),
  wallet_id: z.string(),
  occurred_at: z.iso.datetime(),
  source: z.enum(["manual", "import", "monobank"]),
  amount: decimalString,
  currency: currencyCode,
  settlement_amount: decimalString,
  settlement_currency: currencyCode,
  description: z.string(),
  merchant_name: z.string().nullable(),
  category_id: z.string().nullable(),
  /** The other side of an internal transfer between the user's wallets. */
  transfer_transaction_id: z.string().nullable().default(null),
  converted: historicalConversionSchema.optional(),
});

export type Transaction = z.infer<typeof transactionSchema>;

export const transactionPageSchema = z.object({
  transactions: z.array(transactionSchema),
  next_cursor: z.string().nullable(),
});

export type TransactionPage = z.infer<typeof transactionPageSchema>;

/** Body of POST /transactions/quick; PATCH takes any part of it. */
export interface TransactionInput {
  wallet_id: string;
  amount: string;
  currency: string;
  settlement_amount?: string;
  description: string;
  category_id?: string | null;
  occurred_at?: string;
}

/** Query parameters of GET /transactions, without paging. */
export interface TransactionFilters {
  wallet_id?: string;
  category_id?: string;
  type?: CategoryKind;
  from?: string;
  to?: string;
  search?: string;
  transfer?: "linked" | "unlinked";
  display_currency?: string;
}

export const transferResponseSchema = z.object({
  transaction: transactionSchema,
  counterpart: transactionSchema.optional(),
});

const percentage = z.string().regex(/^\d+(\.\d+)?$/);

const unconvertedSchema = z.object({
  count: z.number().int(),
  by_currency: z.array(
    z.object({
      currency: currencyCode,
      count: z.number().int(),
      reason: z.enum(["not_published", "provider_unavailable"]),
    }),
  ),
});

const categoryTotalSchema = z.object({
  category_id: z.string().nullable(),
  total: decimalString,
  percentage,
  count: z.number().int(),
});

export type CategoryTotal = z.infer<typeof categoryTotalSchema>;

export const analyticsSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  timezone: z.string(),
  display_currency: currencyCode,
  exclude_transfers: z.boolean(),
  unconverted: unconvertedSchema,
  total_expenses: decimalString,
  total_income: decimalString,
  net: decimalString,
  expense_count: z.number().int(),
  income_count: z.number().int(),
  expense_categories: z.array(categoryTotalSchema),
  income_categories: z.array(categoryTotalSchema),
});

export type AnalyticsSummary = z.infer<typeof analyticsSummarySchema>;

export const analyticsTrendsSchema = z.object({
  from: z.string(),
  to: z.string(),
  interval: z.enum(["day", "month"]),
  timezone: z.string(),
  display_currency: currencyCode,
  exclude_transfers: z.boolean(),
  unconverted: unconvertedSchema,
  series: z.array(
    z.object({
      period: z.string(),
      expenses: decimalString,
      income: decimalString,
      net: decimalString,
    }),
  ),
});

export type AnalyticsTrends = z.infer<typeof analyticsTrendsSchema>;

export type TrendPoint = AnalyticsTrends["series"][number];

export type TrendInterval = AnalyticsTrends["interval"];

/** Query parameters shared by the analytics endpoints. Days are YYYY-MM-DD in the user's time zone. */
export interface AnalyticsParams {
  from: string;
  to: string;
  display_currency: string;
  exclude_transfers: boolean;
}
