import type { TransactionRow } from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";

export type MerchantFlag = NonNullable<TransactionRow["merchantFlag"]>;

/** MCC codes of online and remote sellers (Q23): 5964-5969 direct marketing, 5815-5818 digital goods. */
const ONLINE_MCC = /^(596[4-9]|581[5-8])$/;

/** Marketplaces and web shops recognised by name (Q23). Matched as whole words of the merchant key. */
export const ONLINE_MERCHANTS = [
  "rozetka",
  "prom",
  "aliexpress",
  "amazon",
  "ebay",
  "temu",
  "olx",
  "shein",
];

/** Payment aggregators: the card statement names the processor, not the shop (Q23). */
export const AGGREGATORS = [
  "liqpay",
  "fondy",
  "wayforpay",
  "portmone",
  "easypay",
  "ipay",
  "paypal",
  "stripe",
];

const BOUNDARY = String.raw`[^\p{L}\p{N}]`;

const wordsPattern = (names: string[]) =>
  new RegExp(`(?:^|${BOUNDARY})(?:${names.join("|")})(?:$|${BOUNDARY})`, "u");

const ONLINE_NAME = wordsPattern(ONLINE_MERCHANTS);
const AGGREGATOR_NAME = wordsPattern(AGGREGATORS);

export interface FlagInput {
  /** From merchantKey(): lowercase, without card noise. */
  merchantKey: string;
  mcc: string | null;
  /** From the bank or the model; null when nobody recognised the merchant. */
  merchantName: string | null;
  source: TransactionRow["source"];
  /** Signed settlement amount. */
  settlementAmount: string;
}

/**
 * Whether a purchase needs a second look (Q23). Only money out is judged.
 *
 * 1. An online MCC or a known marketplace name: "online_store".
 * 2. A payment aggregator name: "unclear" (the shop behind it is unknown).
 * 3. Another MCC: fine.
 * 4. No MCC and no recognised merchant: "unclear". Rows the user typed in
 *    themselves are exempt from this last rule, since they know what they bought.
 */
export function merchantFlag(input: FlagInput): MerchantFlag {
  if (!new Decimal(input.settlementAmount).isNegative()) return "none";

  const text = input.merchantKey;

  if ((input.mcc && ONLINE_MCC.test(input.mcc)) || ONLINE_NAME.test(text)) return "online_store";

  if (AGGREGATOR_NAME.test(text)) return "unclear";

  if (input.mcc) return "none";

  if (input.source === "manual") return "none";

  return input.merchantName ? "none" : "unclear";
}
