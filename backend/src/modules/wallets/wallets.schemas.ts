import { z } from "zod";
import {
  WALLET_KINDS,
  WALLET_SOURCES,
  WALLET_TYPES,
} from "../../infrastructure/database/schema/index.js";
import { getMinorUnits } from "../../shared/money/currencies.js";
import { Decimal } from "../../shared/money/decimal.js";
import { serializeMoney } from "../../shared/money/money.js";
import { moneyAmountSchema } from "../../shared/money/schemas.js";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { nameSchema } from "../../shared/validation/text.js";
import { displayCurrencySchema, liveConversionSchema } from "../currencies/rates.schemas.js";
import type { WalletWithBalance } from "./wallets.repository.js";

export const createWalletBodySchema = z
  .object({
    name: nameSchema(100),
    type: z.enum(WALLET_TYPES),
    currency: currencyCodeSchema,
    initial_balance: moneyAmountSchema.default("0"),
  })
  .strict();

/** The currency is fixed at creation: changing it would reinterpret every amount. */
export const updateWalletBodySchema = z
  .object({
    name: nameSchema(100).optional(),
    type: z.enum(WALLET_TYPES).optional(),
    initial_balance: moneyAmountSchema.optional(),
    archived: z.boolean().optional(),
  })
  .strict();

export const listWalletsQuerySchema = z.object({
  include_archived: z.enum(["true", "false"]).default("false"),
  display_currency: displayCurrencySchema.optional(),
});

export const walletResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  type: z.enum(WALLET_TYPES),
  currency: z.string(),
  initial_balance: z.string(),
  balance: z.string().describe("Initial balance plus all transactions, in the wallet currency"),
  source: z.enum(WALLET_SOURCES),
  kind: z.enum(WALLET_KINDS).describe("jar: a Monobank savings jar; regular: any other wallet"),
  archived: z.boolean(),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
  converted_balance: liveConversionSchema
    .optional()
    .describe("The balance at current rates; only with display_currency on the list"),
});

export type WalletResponse = z.infer<typeof walletResponseSchema>;

export function toWalletResponse(wallet: WalletWithBalance): WalletResponse {
  return {
    id: wallet.id,
    name: wallet.name,
    type: wallet.type,
    currency: wallet.currency,
    initial_balance: serializeMoney(new Decimal(wallet.initialBalance), wallet.currency),
    // A sum can exceed the column range of a single amount, so it is only
    // padded to the currency's minor units, not range-checked.
    balance: new Decimal(wallet.balance).toFixed(getMinorUnits(wallet.currency)),
    source: wallet.source,
    kind: wallet.kind,
    archived: wallet.archivedAt !== null,
    created_at: wallet.createdAt.toISOString(),
    updated_at: wallet.updatedAt.toISOString(),
  };
}
