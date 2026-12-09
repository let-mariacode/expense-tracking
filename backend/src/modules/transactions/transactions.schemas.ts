import { z } from "zod";
import {
  CATEGORY_SOURCES,
  TRANSACTION_SOURCES,
  type TransactionRow,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { moneyAmountSchema } from "../../shared/money/schemas.js";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { textSchema } from "../../shared/validation/text.js";
import { displayCurrencySchema, historicalConversionSchema } from "../currencies/rates.schemas.js";

/** ISO 8601 with "Z" or an offset; stored in UTC. */
const instantSchema = z.iso
  .datetime({ offset: true })
  .refine((value) => {
    const year = new Date(value).getUTCFullYear();

    return year >= 1900 && year <= 2100;
  }, "Must be between the years 1900 and 2100")
  .describe("ISO 8601 timestamp with a timezone");

const descriptionSchema = textSchema(500);

export const quickTransactionBodySchema = z
  .object({
    wallet_id: z.uuid(),
    amount: moneyAmountSchema.describe("Signed: negative is money out"),
    currency: currencyCodeSchema.optional().describe("Defaults to the wallet currency"),
    settlement_amount: moneyAmountSchema
      .optional()
      .describe("What the wallet was charged; required for another currency"),
    description: descriptionSchema.default(""),
    category_id: z.uuid().nullable().optional(),
    occurred_at: instantSchema.optional().describe("Defaults to now"),
  })
  .strict();

export const updateTransactionBodySchema = z
  .object({
    wallet_id: z.uuid().optional(),
    amount: moneyAmountSchema.optional(),
    currency: currencyCodeSchema.optional(),
    settlement_amount: moneyAmountSchema.optional(),
    description: descriptionSchema.optional(),
    category_id: z.uuid().nullable().optional(),
    occurred_at: instantSchema.optional(),
  })
  .strict();

export const listTransactionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
  wallet_id: z.uuid().optional(),
  category_id: z.union([z.uuid(), z.literal("none")]).optional(),
  type: z.enum(["income", "expense"]).optional(),
  from: instantSchema.optional().describe("Inclusive"),
  to: instantSchema.optional().describe("Exclusive"),
  search: textSchema(100).optional(),
  transfer: z
    .enum(["linked", "unlinked"])
    .optional()
    .describe("linked: only transfers; unlinked: only transactions that are not transfers"),
  display_currency: displayCurrencySchema.optional(),
});

export const transactionResponseSchema = z.object({
  id: z.uuid(),
  wallet_id: z.uuid(),
  occurred_at: z.iso.datetime(),
  source: z.enum(TRANSACTION_SOURCES),
  amount: z.string(),
  currency: z.string(),
  settlement_amount: z.string(),
  settlement_currency: z.string(),
  description: z.string(),
  merchant_name: z.string().nullable(),
  mcc: z.string().nullable(),
  merchant_key: z
    .string()
    .nullable()
    .describe("What merchant rules match on; empty or null when there is no merchant"),
  category_id: z.uuid().nullable(),
  category_source: z.enum(CATEGORY_SOURCES).nullable(),
  transfer_transaction_id: z
    .uuid()
    .nullable()
    .describe("The other side of an internal transfer between the user's wallets"),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  converted: historicalConversionSchema
    .optional()
    .describe(
      "Settlement amount in the display currency at the NBU rates of the transaction's day; only with display_currency",
    ),
});

export type TransactionResponse = z.infer<typeof transactionResponseSchema>;

const money = (amount: string, currency: string) => serializeMoney(new Decimal(amount), currency);

export function toTransactionResponse(row: TransactionRow): TransactionResponse {
  return {
    id: row.id,
    wallet_id: row.walletId,
    occurred_at: row.occurredAt.toISOString(),
    source: row.source,
    amount: money(row.amount, row.currency),
    currency: row.currency,
    settlement_amount: money(row.settlementAmount, row.settlementCurrency),
    settlement_currency: row.settlementCurrency,
    description: row.description,
    merchant_name: row.merchantName,
    mcc: row.mcc,
    merchant_key: row.merchantKey,
    category_id: row.categoryId,
    category_source: row.categorySource,
    transfer_transaction_id: row.transferTransactionId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

export const markTransferBodySchema = z
  .object({
    transfer_transaction_id: z.uuid().describe("The transaction on the other side of the transfer"),
  })
  .strict();

export const transferResponseSchema = z.object({
  transaction: transactionResponseSchema,
  counterpart: transactionResponseSchema,
});
