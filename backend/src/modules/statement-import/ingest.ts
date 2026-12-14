import type { Database } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { applyCategoriesById } from "../categorization/apply.js";
import type { NormalizedTransaction } from "./types.js";

export interface IngestTarget {
  userId: string;
  walletId: string;
  /** The wallet's currency: the settlement currency of every row. */
  walletCurrency: string;
  /** The import (or sync) batch the new rows belong to. */
  batchId: string;
  /** Where the rows come from. Defaults to a statement import. */
  source?: "import" | "monobank";
}

export interface IngestItem {
  transaction: NormalizedTransaction;
  /** From fingerprintStatement, computed over the whole statement. */
  fingerprint: string;
  /** Four-digit merchant category code, when the source has one. */
  mcc?: string | undefined;
  /** A blocked amount that may still change (a bank hold). Defaults to posted. */
  pending?: boolean | undefined;
  /** Extra facts a bank gives about the movement (Monobank). */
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

/** Rows per INSERT: well under PostgreSQL's limit on bound parameters. */
export const INSERT_CHUNK_SIZE = 400;

/**
 * The shared ingest step (statement imports and Monobank sync): inserts
 * normalized transactions, and skips every one whose deduplication key (or the
 * bank's transaction id) is already stored, in any earlier import, whether the
 * transaction was since edited, categorized or hidden.
 *
 * It is a single INSERT ... ON CONFLICT DO NOTHING per chunk, so it is safe
 * against concurrent imports of the same rows: the database decides which
 * insert wins, and the other sees a duplicate. Rows are inserted in key order
 * so two overlapping imports lock keys in the same order and cannot deadlock.
 *
 * Returns, per item, whether it was inserted (true) or was a duplicate (false).
 * Pass the Drizzle transaction when the caller needs it to be atomic.
 */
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
          // The bank's own name for the other side is the best merchant name there is.
          merchantName: details?.counterpartyName ?? null,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: transactions.id, fingerprint: transactions.dedupFingerprint });

    for (const row of rows) if (row.fingerprint) inserted.add(row.fingerprint);

    // New rows arrive categorized by everything that needs no network.
    await applyCategoriesById(
      db,
      rows.map((row) => row.id),
    );
  }

  // Two items with the same key (the same bank id twice in one file): the first one is the new row.
  const claimed = new Set<string>();

  return items.map(({ fingerprint }) => {
    if (!inserted.has(fingerprint) || claimed.has(fingerprint)) return false;

    claimed.add(fingerprint);

    return true;
  });
}

const compare = (a: string | undefined, b: string | undefined) =>
  a === b ? 0 : (a ?? "") < (b ?? "") ? -1 : 1;
