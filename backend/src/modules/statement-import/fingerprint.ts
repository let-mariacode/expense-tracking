import { createHash } from "node:crypto";

import { normalizeText } from "../../shared/text/normalize.js";

import type { NormalizedTransaction } from "./types.js";

export const FINGERPRINT_VERSION = "v1";

const sha256 = (canonical: unknown[]) =>
  createHash("sha256").update(JSON.stringify(canonical)).digest("hex");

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
