import { z } from "zod";

/**
 * Response shapes of the backend (docs/auth.md, docs/phase-0-foundations.md).
 * Every response is validated before use: API data is untrusted input.
 */
export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  /** The display name; null until the user sets one. */
  name: z.string().nullable(),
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

/** The account export is a document the browser only saves; its content is not read. */
export const accountExportSchema = z.looseObject({ format_version: z.number() });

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
  /** jar: a Monobank savings jar kept as its own wallet. */
  kind: z.enum(["regular", "jar"]).default("regular"),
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

/** One part of a divided purchase. Signed like the transaction, in its settlement currency. */
export const splitPartSchema = z.object({
  id: z.string(),
  amount: decimalString,
  category_id: z.string().nullable(),
  note: z.string(),
});

export type SplitPart = z.infer<typeof splitPartSchema>;

/** Body of PUT /transactions/:id/splits. */
export interface SplitInput {
  amount: string;
  category_id: string | null;
  note: string;
}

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
  /** Which layer chose the category. */
  category_source: z.enum(["manual", "mcc", "merchant_rule", "llm"]).nullable().default(null),
  merchant_key: z.string().nullable().default(null),
  /** Why the purchase deserves a second look: an online store or an unclear merchant. */
  merchant_flag: z.enum(["online_store", "unclear"]).nullable().default(null),
  status: z.enum(["pending", "posted"]).default("posted"),
  /** The merchant category code and what it means (names in both languages). */
  mcc: z.string().nullable().default(null),
  mcc_info: z
    .object({
      group: z.string(),
      group_name_uk: z.string(),
      group_name_en: z.string(),
      name_uk: z.string(),
      name_en: z.string(),
    })
    .nullable()
    .default(null),
  /** The operation code says money was moved: it may be a transfer between own wallets. */
  transfer_hint: z.boolean().default(false),
  /** What the bank says beyond the amount (Monobank). */
  original_mcc: z.string().nullable().default(null),
  counterparty_name: z.string().nullable().default(null),
  counterparty_tax_id: z.string().nullable().default(null),
  bank_comment: z.string().nullable().default(null),
  cashback_amount: z.string().nullable().default(null),
  commission_amount: z.string().nullable().default(null),
  /** The parts of a divided purchase; empty when it is not divided. */
  splits: z.array(splitPartSchema).default([]),
  /** The other side of an internal transfer between the user's wallets. */
  transfer_transaction_id: z.string().nullable().default(null),
  /** For a refund: the purchase it gives money back for (optional link). */
  refund_of_transaction_id: z.string().nullable().default(null),
  converted: historicalConversionSchema.optional(),
});

export type Transaction = z.infer<typeof transactionSchema>;

export const merchantRuleSchema = z.object({
  id: z.string(),
  merchant_key: z.string(),
  kind: z.enum(["income", "expense"]),
  category_id: z.string(),
});

export type MerchantRule = z.infer<typeof merchantRuleSchema>;

export const merchantRuleListSchema = z.object({ rules: z.array(merchantRuleSchema) });

export const ruleCreatedSchema = z.object({
  rule: merchantRuleSchema,
  updated_count: z.number(),
});

export const reclassifiedSchema = z.object({ updated_count: z.number() });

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
  /** Only on PATCH: the purchase a refund gives money back for; null removes the link. */
  refund_of?: string | null;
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
  /** Online-store and unclear-merchant purchases. */
  flag?: "flagged";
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

export const bankFormatSchema = z.enum(["privatbank", "revolut", "wise", "generic"]);

export type BankFormat = z.infer<typeof bankFormatSchema>;

export const importStatusSchema = z.enum(["pending", "processing", "completed", "failed"]);

export type ImportStatus = z.infer<typeof importStatusSchema>;

export const importRowStatusSchema = z.enum(["imported", "duplicate", "skipped", "error"]);

export type ImportRowStatus = z.infer<typeof importRowStatusSchema>;

/** An uploaded statement and, once it is done, its result (docs/phase-4-statement-import.md). */
export const importSchema = z.object({
  id: z.string(),
  wallet_id: z.string(),
  bank_format: bankFormatSchema,
  file_kind: z.enum(["csv", "xlsx", "pdf"]),
  original_filename: z.string(),
  file_size: z.number().int(),
  status: importStatusSchema,
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  total_rows: z.number().int(),
  imported_count: z.number().int(),
  duplicates_skipped: z.number().int(),
  skipped_count: z.number().int(),
  error_count: z.number().int(),
  created_at: z.iso.datetime(),
  started_at: z.iso.datetime().nullable(),
  finished_at: z.iso.datetime().nullable(),
});

export type Import = z.infer<typeof importSchema>;

export const importListSchema = z.object({ imports: z.array(importSchema) });

export const importDetailSchema = importSchema.extend({
  errors: z.array(
    z.object({ row_number: z.number().int(), code: z.string(), message: z.string() }),
  ),
  errors_truncated: z.boolean(),
  /** Rows stored by this import that match another source in amount and time but not in text. */
  possible_duplicates_count: z.number().int().default(0),
  possible_duplicates: z
    .array(
      z.object({
        transaction_id: z.string(),
        existing_transaction_id: z.string(),
        description: z.string(),
        existing_description: z.string(),
        occurred_at: z.string(),
        amount: z.string(),
        currency: z.string(),
      }),
    )
    .default([]),
});

export type ImportDetail = z.infer<typeof importDetailSchema>;

export const importRowsSchema = z.object({
  rows: z.array(
    z.object({
      row_number: z.number().int(),
      status: importRowStatusSchema,
      code: z.string().nullable(),
      message: z.string().nullable(),
    }),
  ),
  next_after: z.number().int().nullable(),
});

export type ImportRows = z.infer<typeof importRowsSchema>;

/** The Monobank connection (docs/phase-5-monobank.md). The token is never sent back. */
export const monobankStatusSchema = z.object({
  available: z.boolean(),
  connected: z.boolean(),
  status: z.enum(["active", "invalid_token"]).nullable(),
  webhook_registered: z.boolean(),
  /** What the last check of the webhook at the bank found. */
  webhook_state: z.enum(["ok", "repaired", "repair_failed"]).nullable().default(null),
  accounts: z.array(
    z.object({
      wallet_id: z.string(),
      wallet_name: z.string(),
      currency: currencyCode,
      bank_balance: decimalString,
      credit_limit: decimalString,
      history_from: z.iso.datetime(),
      last_synced_at: z.iso.datetime().nullable(),
      syncing: z.boolean(),
      loading_history: z.boolean(),
      archived: z.boolean(),
      error_code: z.string().nullable(),
    }),
  ),
});

export type MonobankStatus = z.infer<typeof monobankStatusSchema>;

/** Column mapping of the generic format, as the backend takes it. */
export interface GenericMappingInput {
  header_row: number;
  date: string | number;
  time?: string | number;
  date_format: "ISO" | "DD.MM.YYYY" | "DD/MM/YYYY" | "MM/DD/YYYY";
  time_zone: string;
  description?: string | number;
  amount?: string | number;
  debit?: string | number;
  credit?: string | number;
  invert_sign?: boolean;
  currency?: string | number;
  settlement_amount?: string | number;
  external_id?: string | number;
  decimal_separator: "auto" | "." | ",";
}
