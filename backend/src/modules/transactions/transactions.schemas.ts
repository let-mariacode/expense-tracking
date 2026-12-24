import { mccInfo } from "../categorization/mcc-reference.js";

import { looksLikeTransfer } from "./transfer-hint.js";

function toMccInfo(code: string | null) {
  const info = mccInfo(code);

  return info
    ? {
        group: info.group,
        group_name_uk: info.groupNameUk,
        group_name_en: info.groupNameEn,
        name_uk: info.nameUk,
        name_en: info.nameEn,
      }
    : null;
}

import { z } from "zod";

import {
  CATEGORY_SOURCES,
  TRANSACTION_SOURCES,
  TRANSACTION_STATUSES,
  type TransactionRow,
  type TransactionSplitRow,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { moneyAmountSchema } from "../../shared/money/schemas.js";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { textSchema } from "../../shared/validation/text.js";
import { displayCurrencySchema, historicalConversionSchema } from "../currencies/rates.schemas.js";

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

const positiveAmountSchema = moneyAmountSchema.refine(
  (value) => new Decimal(value).gt(0),
  "Must be greater than zero",
);

export const createTransferBodySchema = z
  .object({
    from_wallet_id: z.uuid(),
    to_wallet_id: z.uuid(),
    amount: positiveAmountSchema.describe("What leaves the first wallet, in its currency"),
    received_amount: positiveAmountSchema
      .optional()
      .describe("What the second wallet receives; required when the currencies differ"),
    description: descriptionSchema.default(""),
    occurred_at: instantSchema.optional().describe("Defaults to now"),
  })
  .strict();

export const quickTransactionHeadersSchema = z.object({
  "idempotency-key": z
    .string()
    .regex(/^[\x21-\x7e]{8,100}$/, "8 to 100 visible ASCII characters")
    .optional()
    .describe("Repeating a request with the same key returns the first result, for 24 hours"),
});

export const updateTransactionBodySchema = z
  .object({
    wallet_id: z.uuid().optional(),
    amount: moneyAmountSchema.optional(),
    currency: currencyCodeSchema.optional(),
    settlement_amount: moneyAmountSchema.optional(),
    description: descriptionSchema.optional(),
    merchant_name: textSchema(200)
      .nullable()
      .optional()
      .describe(
        "The cleaned name of the payee; null removes it. Allowed on any transaction: the bank's description is kept as it is",
      ),
    category_id: z.uuid().nullable().optional(),
    occurred_at: instantSchema.optional(),
    refund_of: z
      .uuid()
      .nullable()
      .optional()
      .describe(
        "For a refund (money in): the purchase it gives money back for; null removes the link. Allowed on any transaction, imported ones too",
      ),
  })
  .strict();

export const listTransactionsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
  wallet_id: z.uuid().optional(),
  category_id: z.union([z.uuid(), z.literal("none")]).optional(),
  type: z.enum(["income", "expense"]).optional(),
  date_from: instantSchema.optional().describe("Inclusive"),
  date_to: instantSchema.optional().describe("Exclusive"),
  search: textSchema(100).optional(),
  flag: z
    .enum(["flagged", "online_store", "unclear"])
    .optional()
    .describe("flagged: online-store or unclear-merchant purchases; or one of the two kinds (Q23)"),
  split: z
    .enum(["split", "unsplit"])
    .optional()
    .describe("split: only transactions divided into parts; unsplit: only undivided ones"),
  transfer: z
    .enum(["linked", "unlinked"])
    .optional()
    .describe("linked: only transfers; unlinked: only transactions that are not transfers"),
  display_currency: displayCurrencySchema.optional(),
});

export const splitPartResponseSchema = z.object({
  id: z.uuid(),
  amount: z.string().describe("Signed like the transaction, in its settlement currency"),
  category_id: z.uuid().nullable(),
  note: z.string(),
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
  status: z
    .enum(TRANSACTION_STATUSES)
    .describe("pending: a blocked amount the bank may still change; posted: final"),
  mcc_info: z
    .object({
      group: z.string().describe("Group code of the MCC dataset, e.g. ROS or TS"),
      group_name_uk: z.string(),
      group_name_en: z.string(),
      name_uk: z.string(),
      name_en: z.string(),
    })
    .nullable()
    .describe("What the merchant category code means; null without a code or for an unlisted one"),
  transfer_hint: z
    .boolean()
    .describe(
      "True when the code of the operation says money was moved (transfer, top-up, cash) and it is not linked yet: it may be a transfer between the user's own wallets",
    ),
  original_mcc: z.string().nullable().describe("The code the bank first used, when it differs"),
  counterparty_name: z.string().nullable().describe("Who got the money, as the bank names them"),
  counterparty_tax_id: z.string().nullable(),
  bank_comment: z.string().nullable().describe("The note written in the bank's own app"),
  cashback_amount: z.string().nullable().describe("Cashback in the settlement currency"),
  commission_amount: z.string().nullable().describe("The bank's fee in the settlement currency"),
  merchant_key: z
    .string()
    .nullable()
    .describe("What merchant rules match on; empty or null when there is no merchant"),
  merchant_flag: z
    .enum(["online_store", "unclear"])
    .nullable()
    .describe("Why the purchase deserves a second look; null when nothing stands out (Q23)"),
  category_id: z.uuid().nullable(),
  category_source: z.enum(CATEGORY_SOURCES).nullable(),
  splits: z
    .array(splitPartResponseSchema)
    .describe(
      "The parts of a divided purchase, in order; empty when it is not split. Analytics count the parts instead of the transaction",
    ),
  transfer_transaction_id: z
    .uuid()
    .nullable()
    .describe("The other side of an internal transfer between the user's wallets"),
  refund_of_transaction_id: z
    .uuid()
    .nullable()
    .describe("For a refund: the purchase it gives money back for (optional link)"),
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

export function toSplitPartResponse(part: TransactionSplitRow, currency: string) {
  return {
    id: part.id,
    amount: money(part.amount, currency),
    category_id: part.categoryId,
    note: part.note,
  };
}

export function toTransactionResponse(
  row: TransactionRow,
  splits: readonly TransactionSplitRow[] = [],
  inJar = false,
): TransactionResponse {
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
    status: row.status,
    mcc_info: toMccInfo(row.mcc),
    transfer_hint: looksLikeTransfer(row, inJar),
    original_mcc: row.originalMcc,
    counterparty_name: row.counterpartyName,
    counterparty_tax_id: row.counterpartyTaxId,
    bank_comment: row.bankComment,
    cashback_amount: row.cashbackAmount ? money(row.cashbackAmount, row.settlementCurrency) : null,
    commission_amount: row.commissionAmount
      ? money(row.commissionAmount, row.settlementCurrency)
      : null,
    merchant_key: row.merchantKey,
    merchant_flag: row.merchantFlag === "none" ? null : row.merchantFlag,
    category_id: row.categoryId,
    category_source: row.categorySource,
    splits: splits.map((part) => toSplitPartResponse(part, row.settlementCurrency)),
    transfer_transaction_id: row.transferTransactionId,
    refund_of_transaction_id: row.refundOfTransactionId,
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

export const replaceSplitsBodySchema = z
  .object({
    splits: z
      .array(
        z
          .object({
            amount: moneyAmountSchema.describe(
              "Signed like the transaction, in its settlement currency",
            ),
            category_id: z.uuid().nullable().optional(),
            note: textSchema(200).default(""),
          })
          .strict(),
      )
      .min(2)
      .max(20)
      .describe("The parts must add up to the transaction's settlement amount exactly"),
  })
  .strict();
