/**
 * Merchant category codes (ISO 18245) mapped to system category slugs. The
 * table in docs/phase-6-categorization.md mirrors this one and is what Nick
 * reviews.
 *
 * Codes left out on purpose, because they do not say what was bought: money
 * transfers and cash (4829, 6010-6012, 6051, 6211, 6536-6540), and catch-alls
 * (5999, 7299, 7399, 8999).
 */
import { mccInfo } from "./mcc-reference.js";

export type MccRange = number | [from: number, to: number];

export const MCC_CATEGORIES: Record<string, MccRange[]> = {
  groceries: [5297, 5298, 5300, 5411, 5422, 5441, 5451, 5462, 5499, 5715, 5921],
  restaurants: [[5811, 5814]],
  transport: [
    4011, 4111, 4112, 4121, 4131, 4784, 4789, 5013, 5172, 5511, 5521, 5531, 5532, 5533, 5541, 5542,
    5552, 5571, 5983, 7511, 7523, 7524, 7531, 7534, 7535, 7538, 7542, 7549,
  ],
  housing: [
    1520, 1711, 1731, 1740, 1750, 1761, 1771, 1799, 5039, 5200, 5211, 5231, 5251, 5261, 5712, 5713,
    5714, 5718, 5719, 5722, 6513, 7217, 7342, 7349, 7692, 7699,
  ],
  utilities: [4900],
  communication: [4812, 4813, 4814, 4815, 4816, 4821],
  health: [
    4119, 5047, 5122, 5912, 5975, 5976, 7280, 8011, 8021, 8031, 8041, 8042, 8043, 8049, 8050, 8044,
    8062, 8071, 8099,
  ],
  personal_care: [5977, 7210, 7211, 7216, 7230, 7297, 7298],
  clothing: [
    5137, 5139, 5611, 5621, 5631, 5641, 5651, 5655, 5661, 5681, 5691, 5697, 5698, 5699, 5931, 5948,
    7251, 7296,
  ],
  shopping: [
    5045, 5111, 5262, 5309, 5310, 5311, 5331, 5399, 5732, 5734, 5940, 5941, 5943, 5944, 5945, 5946,
    5949, 5950, 5961, 5964, 5965, 5966, 5969, 5970, 5971, 5972, 5973, 5978, 5993, 5995,
  ],
  entertainment: [
    5733,
    5735,
    5816,
    7032,
    7033,
    7829,
    7832,
    7841,
    7911,
    7922,
    7929,
    7932,
    7933,
    7941,
    [7991, 7999],
  ],
  subscriptions: [4899, 5815, 5817, 5818, 5968, 7372],
  travel: [
    [3000, 3299],
    [3351, 3441],
    [3501, 3999],
    4411,
    4511,
    4582,
    4722,
    7011,
    7012,
    7512,
    7513,
    7519,
  ],
  education: [5192, 5942, 5994, 8211, 8220, 8241, 8244, 8249, 8299, 8351],
  gifts_donations: [5947, 5992, 8398, 8661],
  fees_taxes: [7276, 9211, 9222, 9311, 9399, 9405, 9411],
};

/**
 * Codes of money moving rather than being spent: transfers, top-ups, cash and
 * quasi-cash. They carry no category (see above), but they often are the one
 * side of a movement between the user's own wallets.
 */
export const TRANSFER_MCC: ReadonlySet<number> = new Set([
  4829, 6010, 6011, 6012, 6051, 6536, 6537, 6538, 6540,
]);

/**
 * The fallback for codes the table above does not list: the group the MCC
 * dataset puts the code in. Only groups whose codes all mean the same kind of
 * purchase are used (hotels, airlines and car rental are travel; vehicle
 * dealers are transport; entertainment services are entertainment). Mixed
 * groups (retail, miscellaneous stores, personal and business services,
 * service providers) are never used: their codes are listed one by one.
 */
export const MCC_GROUP_CATEGORIES: Record<string, string> = {
  AL: "travel",
  HR: "travel",
  CR: "travel",
  CV: "transport",
  ES: "entertainment",
};

/**
 * Codes the group fallback must not categorize although their group is used:
 * the dataset files 6236 (securities) under airlines.
 */
export const MCC_NEVER_BY_GROUP: ReadonlySet<number> = new Set([6236]);

/**
 * The system category of an expense with this code, if the code says enough:
 * the table above first, then the code's group in the MCC dataset.
 */
export function categoryOfMcc(mcc: string | null): string | undefined {
  if (!mcc) return undefined;

  const code = Number(mcc);

  for (const [slug, ranges] of Object.entries(MCC_CATEGORIES)) {
    const found = ranges.some((range) =>
      typeof range === "number" ? range === code : code >= range[0] && code <= range[1],
    );

    if (found) return slug;
  }

  if (MCC_NEVER_BY_GROUP.has(code) || TRANSFER_MCC.has(code)) return undefined;

  const group = mccInfo(mcc)?.group;

  return group ? MCC_GROUP_CATEGORIES[group] : undefined;
}
