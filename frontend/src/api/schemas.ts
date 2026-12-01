import { z } from "zod";

/**
 * Response shapes of the backend (docs/auth.md, docs/phase-0-foundations.md).
 * Every response is validated before use: API data is untrusted input.
 */
export const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  base_currency: z.string().regex(/^[A-Z]{3}$/),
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

export const walletSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: walletTypeSchema,
  currency: currencyCode,
  initial_balance: decimalString,
  balance: decimalString,
  source: z.enum(["manual", "monobank"]),
  archived: z.boolean(),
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
}
