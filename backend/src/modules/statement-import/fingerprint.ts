import { createHash } from "node:crypto";
import { normalizeText } from "../../shared/text/normalize.js";
import type { NormalizedTransaction } from "./types.js";

/**
 * Version of the deduplication key. It is a compatibility contract: stored
 * keys are compared with newly computed ones, so changing the canonical input
 * would let every old transaction be imported again. A change needs a new
 * version and a migration of the stored keys. See docs/phase-4-statement-import.md.
 */
export const FINGERPRINT_VERSION = "v1";

const sha256 = (canonical: unknown[]) =>
  createHash("sha256").update(JSON.stringify(canonical)).digest("hex");

/**
 * The deduplication key of a transaction, 64 hex characters (SHA-256).
 *
 * - With the bank's own transaction id: the wallet and that id. Nothing else
 *   is read, so a statement that shows the same transaction slightly
 *   differently still matches.
 * - Without: the wallet, the instant (UTC, ISO 8601 with milliseconds), the
 *   amount and currency, the normalized description (NFC, whitespace
 *   collapsed, lowercase) and `occurrence`, the 0-based number of the earlier
 *   rows of the same statement that are identical in all of those. Two real
 *   identical purchases in one statement get different keys; the same
 *   statement imported again gets the same keys.
 *
 * The input is a JSON array, so no value can run into the next one.
 */
export function dedupFingerprint(
  walletId: string,
  transaction: NormalizedTransaction,
  occurrence: number,
): string {
  if (transaction.providerTransactionId) {
    return sha256([FINGERPRINT_VERSION, "id", walletId, transaction.providerTransactionId]);
  }

  return sha256([
    FINGERPRINT_VERSION,
    "row",
    walletId,
    transaction.occurredAt.toISOString(),
    transaction.amount,
    transaction.currency,
    normalizeText(transaction.description),
    occurrence,
  ]);
}

/** Keys for all transactions of one statement, in file order, numbering identical rows. */
export function fingerprintStatement(
  walletId: string,
  transactions: NormalizedTransaction[],
): string[] {
  const seen = new Map<string, number>();

  return transactions.map((transaction) => {
    const identity = JSON.stringify([
      transaction.occurredAt.toISOString(),
      transaction.amount,
      transaction.currency,
      normalizeText(transaction.description),
    ]);

    const occurrence = seen.get(identity) ?? 0;

    seen.set(identity, occurrence + 1);

    return dedupFingerprint(walletId, transaction, occurrence);
  });
}
