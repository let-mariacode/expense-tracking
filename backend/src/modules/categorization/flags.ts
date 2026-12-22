import type { TransactionRow } from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";

export type MerchantFlag = NonNullable<TransactionRow["merchantFlag"]>;

const ONLINE_MCC = /^(5961|5962|596[4-9]|581[5-8]|5262)$/;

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

export const KNOWN_SERVICES = [
  "uber",
  "bolt",
  "uklon",
  "netflix",
  "spotify",
  "youtube",
  "glovo",
  "wolt",
  "steam",
  "apple",
  "google",
];

const BOUNDARY = String.raw`[^\p{L}\p{N}]`;

const wordsPattern = (names: string[]) =>
  new RegExp(`(?:^|${BOUNDARY})(?:${names.join("|")})(?:$|${BOUNDARY})`, "u");

const ONLINE_NAME = wordsPattern(ONLINE_MERCHANTS);
const AGGREGATOR_NAME = wordsPattern(AGGREGATORS);
const KNOWN_NAME = wordsPattern(KNOWN_SERVICES);

export interface FlagInput {
  merchantKey: string;
  mcc: string | null;
  merchantName: string | null;
  source: TransactionRow["source"];
  settlementAmount: string;
  unrecognised?: boolean | undefined;
}

export function merchantFlag(input: FlagInput): MerchantFlag {
  if (!new Decimal(input.settlementAmount).isNegative()) return "none";

  const text = input.merchantKey;

  if ((input.mcc && ONLINE_MCC.test(input.mcc)) || ONLINE_NAME.test(text)) return "online_store";

  if (AGGREGATOR_NAME.test(text)) return "unclear";

  if (input.unrecognised) return "unclear";

  if (input.source === "manual") return "none";

  if (input.mcc) return "none";

  if (KNOWN_NAME.test(text)) return "none";

  return input.merchantName ? "none" : "unclear";
}
