import { z } from "zod";

export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  email_verified: z.boolean(),
  pending_email: z.string().nullable(),
  name: z.string().nullable(),
  base_currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().min(1),
  ai_suggestions: z.boolean(),
  ai_suggestions_answered: z.boolean(),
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

export const splitPartSchema = z.object({
  id: z.string(),
  amount: decimalString,
  category_id: z.string().nullable(),
  note: z.string(),
});

export type SplitPart = z.infer<typeof splitPartSchema>;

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
  category_source: z.enum(["manual", "mcc", "merchant_rule", "llm"]).nullable().default(null),
  merchant_key: z.string().nullable().default(null),
  merchant_flag: z.enum(["online_store", "unclear"]).nullable().default(null),
  status: z.enum(["pending", "posted"]).default("posted"),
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
  transfer_hint: z.boolean().default(false),
  original_mcc: z.string().nullable().default(null),
  counterparty_name: z.string().nullable().default(null),
  counterparty_tax_id: z.string().nullable().default(null),
  bank_comment: z.string().nullable().default(null),
  cashback_amount: z.string().nullable().default(null),
  commission_amount: z.string().nullable().default(null),
  splits: z.array(splitPartSchema).default([]),
  transfer_transaction_id: z.string().nullable().default(null),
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

export interface TransactionInput {
  wallet_id: string;
  amount: string;
  currency: string;
  settlement_amount?: string;
  description: string;
  category_id?: string | null;
  occurred_at?: string;
  refund_of?: string | null;
}

export interface TransferInput {
  from_wallet_id: string;
  to_wallet_id: string;
  amount: string;
  received_amount?: string;
  description: string;
  occurred_at?: string;
}

export interface TransactionFilters {
  wallet_id?: string;
  category_id?: string;
  type?: CategoryKind;
  date_from?: string;
  date_to?: string;
  search?: string;
  transfer?: "linked" | "unlinked";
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

export const topExpensesSchema = z.object({
  display_currency: currencyCode,
  expenses: z.array(z.object({ transaction: transactionSchema, amount: decimalString })),
});

export type TopExpenses = z.infer<typeof topExpensesSchema>;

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

export interface AnalyticsParams {
  from: string;
  to: string;
  display_currency: string;
  exclude_transfers: boolean;
  wallet_id?: string;
}

export const bankFormatSchema = z.enum(["privatbank", "revolut", "wise", "generic"]);

export type BankFormat = z.infer<typeof bankFormatSchema>;

export const importStatusSchema = z.enum(["pending", "processing", "completed", "failed"]);

export type ImportStatus = z.infer<typeof importStatusSchema>;

export const importRowStatusSchema = z.enum(["imported", "duplicate", "skipped", "error"]);

export type ImportRowStatus = z.infer<typeof importRowStatusSchema>;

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

export const monobankStatusSchema = z.object({
  available: z.boolean(),
  connected: z.boolean(),
  status: z.enum(["active", "invalid_token"]).nullable(),
  webhook_registered: z.boolean(),
  webhook_state: z.enum(["ok", "repaired", "repair_failed"]).nullable().default(null),
  next_statement_at: z.iso.datetime().nullable().default(null),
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
      history_progress: z
        .object({
          total_requests: z.number().int(),
          done_requests: z.number().int(),
          remaining_requests: z.number().int(),
        })
        .nullable()
        .default(null),
      archived: z.boolean(),
      error_code: z.string().nullable(),
    }),
  ),
});

export type MonobankStatus = z.infer<typeof monobankStatusSchema>;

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
  balance?: string | number;
  pdf_header_line?: number;
}

export const pdfPreviewSchema = z.object({
  lines: z.array(z.array(z.string())),
  header_line: z.number().int().nullable(),
  columns: z.array(z.string()),
  mapping: z.custom<GenericMappingInput>((value) => typeof value === "object").nullable(),
  template_used: z.boolean(),
  rows: z.array(
    z.object({
      row_number: z.number().int(),
      cells: z.array(z.string()),
      error: z.object({ code: z.string(), message: z.string() }).nullable(),
    }),
  ),
  total_rows: z.number().int(),
  error_count: z.number().int(),
  balance: z.object({
    checked: z.number().int(),
    mismatch_count: z.number().int(),
    mismatches: z.array(
      z.object({ row_number: z.number().int(), expected: z.string(), actual: z.string() }),
    ),
  }),
});

export type PdfPreview = z.infer<typeof pdfPreviewSchema>;

export const notificationListSchema = z.object({
  notifications: z.array(
    z.object({
      id: z.string(),
      kind: z.enum([
        "import_finished",
        "import_failed",
        "sync_done",
        "sync_failed",
        "rates_updated",
      ]),
      params: z.record(z.string(), z.union([z.string(), z.number()])),
      created_at: z.iso.datetime(),
      read: z.boolean(),
    }),
  ),
});

export type ServerNotification = z.infer<typeof notificationListSchema>["notifications"][number];
