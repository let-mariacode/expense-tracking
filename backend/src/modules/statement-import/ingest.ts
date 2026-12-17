import type { Database } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { applyCategoriesById } from "../categorization/apply.js";

import type { NormalizedTransaction } from "./types.js";

export interface IngestTarget {
  userId: string;
  walletId: string;
  walletCurrency: string;
  batchId: string;
  source?: "import" | "monobank";
}

export interface IngestItem {
  transaction: NormalizedTransaction;
  fingerprint: string;
  mcc?: string | undefined;
  pending?: boolean | undefined;
  details?:
    | {
        originalMcc: string | null;
        counterpartyName: string | null;
        counterpartyTaxId: string | null;
        bankComment: string | null;
        cashbackAmount: string | null;
        commissionAmount: string | null;
      }
    | undefined;
}

export const INSERT_CHUNK_SIZE = 400;

export async function ingestTransactions(
  db: Database,
  target: IngestTarget,
  items: IngestItem[],
): Promise<boolean[]> {
  const inserted = new Set<string>();

  const order = items
    .map((_, index) => index)
    .toSorted((a, b) => compare(items[a]?.fingerprint, items[b]?.fingerprint) || a - b);

  for (let start = 0; start < order.length; start += INSERT_CHUNK_SIZE) {
    const chunk = order
      .slice(start, start + INSERT_CHUNK_SIZE)
      .map((index) => items[index] as IngestItem);

    const rows = await db
      .insert(transactions)
      .values(
        chunk.map(({ transaction, fingerprint, mcc, pending, details }) => ({
          userId: target.userId,
          walletId: target.walletId,
          source: target.source ?? ("import" as const),
          batchId: target.batchId,
          status: pending ? ("pending" as const) : ("posted" as const),
          occurredAt: transaction.occurredAt,
          amount: transaction.amount,
          currency: transaction.currency,
          settlementAmount: transaction.settlementAmount,
          settlementCurrency: target.walletCurrency,
          description: transaction.description,
          normalizedDescription: normalizeText(transaction.description),
          providerTransactionId: transaction.providerTransactionId ?? null,
          dedupFingerprint: fingerprint,
          mcc: mcc ?? null,
          originalMcc: details?.originalMcc ?? null,
          counterpartyName: details?.counterpartyName ?? null,
          counterpartyTaxId: details?.counterpartyTaxId ?? null,
          bankComment: details?.bankComment ?? null,
          cashbackAmount: details?.cashbackAmount ?? null,
          commissionAmount: details?.commissionAmount ?? null,
          merchantName: details?.counterpartyName ?? null,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: transactions.id, fingerprint: transactions.dedupFingerprint });

    for (const row of rows) if (row.fingerprint) inserted.add(row.fingerprint);

    await applyCategoriesById(
      db,
      rows.map((row) => row.id),
    );
  }

  const claimed = new Set<string>();

  return items.map(({ fingerprint }) => {
    if (!inserted.has(fingerprint) || claimed.has(fingerprint)) return false;

    claimed.add(fingerprint);

    return true;
  });
}

const compare = (a: string | undefined, b: string | undefined) =>
  a === b ? 0 : (a ?? "") < (b ?? "") ? -1 : 1;
