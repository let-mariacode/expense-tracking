import { and, eq, sql } from "drizzle-orm";
import type { Logger } from "pino";
import type { Database } from "../../infrastructure/database/client.js";
import {
  transactions,
  wallets,
  type NewImportRowRecord,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import { fingerprintStatement } from "./fingerprint.js";
import { ingestTransactions } from "./ingest.js";
import { inferOpeningBalance } from "./opening-balance.js";
import { createImportsRepository } from "./imports.repository.js";
import { getParser } from "./parsers/index.js";
import { readXlsx } from "./readers/xlsx.reader.js";
import { readCsv } from "./readers/csv.reader.js";
import { readPdf } from "./readers/pdf.reader.js";
import {
  StatementFileError,
  type ParseContext,
  type RowOutcome,
  type StatementParser,
} from "./types.js";

/** Rows stored in one database transaction: a failed batch is retried whole. */
export const ROWS_PER_BATCH = 500;

export type ProcessResult =
  | { outcome: "completed"; imported: number }
  | { outcome: "failed"; code: string }
  | { outcome: "ignored" };

async function readOutcomes(
  kind: "csv" | "xlsx" | "pdf",
  bytes: Buffer,
  parser: StatementParser,
  context: ParseContext,
): Promise<RowOutcome[]> {
  if (kind === "pdf") {
    if (!parser.parsePdf) {
      throw new StatementFileError("pdf_not_supported", "This format cannot be read from a PDF");
    }

    return parser.parsePdf(await readPdf(bytes), context);
  }

  return parser.parse(kind === "xlsx" ? readXlsx(bytes) : readCsv(bytes), context);
}

async function openingBalanceToApply(
  db: Database,
  wallet: typeof wallets.$inferSelect,
  outcomes: RowOutcome[],
): Promise<string | undefined> {
  if (!new Decimal(wallet.initialBalance).isZero()) return undefined;

  const [existing] = await db
    .select({ id: transactions.id })
    .from(transactions)
    .where(eq(transactions.walletId, wallet.id))
    .limit(1);

  if (existing) return undefined;

  return inferOpeningBalance(outcomes, wallet.currency);
}

/**
 * Processes one uploaded statement: parse, normalize, deduplicate, insert,
 * count. Safe to run again after a crash or a retry:
 *
 * - the import is claimed only while pending or processing, so a finished one is not touched;
 * - each batch stores its transactions and its row outcomes in one database
 *   transaction, and a row outcome already stored is never overwritten, so a
 *   batch done before the crash stays as it was and the counts, taken from
 *   the stored row outcomes at the end, are exact;
 * - the uploaded bytes are dropped as soon as the import is completed or failed.
 *
 * File-level problems fail the import (status failed, with a code); row-level
 * ones are stored per row and do not stop the rest.
 */
export async function processImport(
  db: Database,
  importId: string,
  logger: Pick<Logger, "info" | "warn" | "error">,
): Promise<ProcessResult> {
  const repo = createImportsRepository(db);
  const job = await repo.claim(importId);

  if (!job) return { outcome: "ignored" };

  const fail = async (code: string, message: string): Promise<ProcessResult> => {
    await repo.fail(importId, { code, message });

    return { outcome: "failed", code };
  };

  const bytes = await repo.readFile(importId);

  if (!bytes) return fail("file_missing", "The uploaded file is no longer available");

  const [wallet] = await db.select().from(wallets).where(eq(wallets.id, job.walletId)).limit(1);

  if (!wallet || wallet.userId !== job.userId)
    return fail("wallet_not_found", "The wallet no longer exists");

  let outcomes: RowOutcome[];

  try {
    outcomes = await readOutcomes(job.fileKind, bytes, getParser(job.format, job.mapping), {
      walletCurrency: wallet.currency,
    });
  } catch (err) {
    if (err instanceof StatementFileError) return fail(err.code, err.message);

    // A parser bug or a file nobody anticipated: not retried (it would fail again), never the file's contents in the log.
    logger.error(
      { importId, err: { message: (err as Error).message } },
      "Statement parsing failed",
    );

    return fail("parse_failed", "The file could not be read");
  }

  // The opening balance is optional for the user: a wallet with no initial
  // balance entered (zero) and no transactions yet gets it from the statement.
  // A balance the user did enter is never touched. Worked out before anything
  // is inserted, stored with the first batch.
  const openingBalance = await openingBalanceToApply(db, wallet, outcomes);

  const transactionRows = outcomes.filter((outcome) => outcome.kind === "transaction");

  const fingerprints = fingerprintStatement(
    wallet.id,
    transactionRows.map((outcome) => outcome.transaction),
  );

  const fingerprintOf = new Map(
    transactionRows.map((outcome, index) => [outcome.rowNumber, fingerprints[index] as string]),
  );

  for (let start = 0; start < outcomes.length; start += ROWS_PER_BATCH) {
    const batch = outcomes.slice(start, start + ROWS_PER_BATCH);

    await db.transaction(async (tx) => {
      // Together with the first batch, so a retry after a crash cannot see the
      // transactions without the balance.
      if (start === 0 && openingBalance !== undefined) {
        await tx
          .update(wallets)
          .set({ initialBalance: openingBalance, updatedAt: new Date() })
          .where(and(eq(wallets.id, wallet.id), sql`${wallets.initialBalance} = 0`));
      }

      const items = batch.flatMap((outcome) =>
        outcome.kind === "transaction"
          ? [
              {
                transaction: outcome.transaction,
                fingerprint: fingerprintOf.get(outcome.rowNumber) as string,
              },
            ]
          : [],
      );

      const inserted = await ingestTransactions(
        tx,
        {
          userId: job.userId,
          walletId: wallet.id,
          walletCurrency: wallet.currency,
          batchId: importId,
        },
        items,
      );

      let next = 0;

      const rows: NewImportRowRecord[] = batch.map((outcome) => {
        if (outcome.kind !== "transaction") {
          return {
            importId,
            rowNumber: outcome.rowNumber,
            status: outcome.kind,
            errorCode: outcome.code,
            errorMessage: outcome.message,
            raw: outcome.raw,
          };
        }

        return {
          importId,
          rowNumber: outcome.rowNumber,
          status: inserted[next++] ? "imported" : "duplicate",
          raw: outcome.raw,
        };
      });

      await createImportsRepository(tx).insertRows(rows);
    });
  }

  const counts = await repo.counts(importId);

  await repo.complete(importId, counts);

  logger.info({ importId, ...counts }, "Statement imported");

  return { outcome: "completed", imported: counts.imported };
}
