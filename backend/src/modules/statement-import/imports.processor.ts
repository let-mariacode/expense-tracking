import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import type { Logger } from "pino";

import type { Database } from "../../infrastructure/database/client.js";
import {
  transactions,
  wallets,
  type NewImportRowRecord,
} from "../../infrastructure/database/schema/index.js";
import { Decimal } from "../../shared/money/decimal.js";
import {
  createNotificationsRepository,
  notifySafely,
} from "../notifications/notifications.repository.js";

import { rejectBadCsvRows } from "./csv-rows.js";
import { fingerprintStatement } from "./fingerprint.js";
import { createImportsRepository } from "./imports.repository.js";
import { ingestTransactions } from "./ingest.js";
import { inferOpeningBalance } from "./opening-balance.js";
import { genericMappingSchema, type GenericMapping } from "./parsers/generic.mapping.js";
import { getParser, headerRowOf } from "./parsers/index.js";
import { findTable, parseTable } from "./pdf-table/read.js";
import { saveTemplate, templateSignature } from "./pdf-table/templates.js";
import { readCsv } from "./readers/csv.reader.js";
import { readPdfIsolated } from "./readers/pdf.isolated.js";
import { readXlsxIsolated } from "./readers/xlsx.isolated.js";
import {
  StatementFileError,
  type ParseContext,
  type RowOutcome,
  type StatementParser,
} from "./types.js";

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
  headerRow: number | undefined,
): Promise<RowOutcome[]> {
  if (kind === "pdf") {
    if (!parser.parsePdf) {
      throw new StatementFileError("pdf_not_supported", "This format cannot be read from a PDF");
    }

    return parser.parsePdf(await readPdfIsolated(bytes), context);
  }

  if (kind === "xlsx") return parser.parse(await readXlsxIsolated(bytes), context);

  const content = readCsv(bytes, headerRow);

  return rejectBadCsvRows(parser.parse(content.grid, context), content, headerRow);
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
    // A removed manual entry is as if it was never there; a removed imported one is not.
    .where(
      and(
        eq(transactions.walletId, wallet.id),
        or(isNull(transactions.deletedAt), ne(transactions.source, "manual")),
      ),
    )
    .limit(1);

  if (existing) return undefined;

  return inferOpeningBalance(outcomes, wallet.currency);
}

export async function processImport(
  db: Database,
  importId: string,
  logger: Pick<Logger, "info" | "warn" | "error">,
): Promise<ProcessResult> {
  const repo = createImportsRepository(db);

  const job = await repo.claim(importId);

  if (!job) return { outcome: "ignored" };

  const notifications = createNotificationsRepository(db);
  const filename = job.originalFilename;

  const fail = async (code: string, message: string): Promise<ProcessResult> => {
    await repo.fail(importId, { code, message });

    await notifySafely(logger, () =>
      notifications.addOnce(job.userId, "import_failed", { filename }, `import:${importId}`),
    );

    return { outcome: "failed", code };
  };

  const bytes = await repo.readFile(importId);

  if (!bytes) return fail("file_missing", "The uploaded file is no longer available");

  const [wallet] = await db.select().from(wallets).where(eq(wallets.id, job.walletId)).limit(1);

  if (!wallet || wallet.userId !== job.userId)
    return fail("wallet_not_found", "The wallet no longer exists");

  let outcomes: RowOutcome[];
  let template: { signature: string; mapping: GenericMapping } | undefined;

  try {
    const parser = getParser(job.format, job.mapping);

    const context = { walletCurrency: wallet.currency };

    if (job.fileKind === "pdf" && job.format === "generic") {
      const mapping = genericMappingSchema.parse(job.mapping);

      const lines = await readPdfIsolated(bytes);
      const table = findTable(lines, { mapping });

      outcomes = parseTable(table, mapping, context);
      template = { signature: templateSignature(lines, table), mapping };
    } else {
      outcomes = await readOutcomes(
        job.fileKind,
        bytes,
        parser,
        context,
        headerRowOf(job.format, job.mapping),
      );
    }
  } catch (err) {
    if (err instanceof StatementFileError) return fail(err.code, err.message);

    logger.error(
      { importId, err: { message: (err as Error).message } },
      "Statement parsing failed",
    );

    return fail("parse_failed", "The file could not be read");
  }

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

  // A mapping that read nothing is not worth offering again.
  if (template && transactionRows.length > 0) {
    await saveTemplate(db, job.userId, template.signature, template.mapping);
  }

  const counts = await repo.counts(importId);

  await repo.complete(importId, counts);

  await notifySafely(logger, () =>
    notifications.addOnce(
      job.userId,
      "import_finished",
      {
        filename,
        imported: counts.imported,
        duplicates: counts.duplicates,
        errors: counts.errors,
      },
      `import:${importId}`,
    ),
  );

  logger.info({ importId, ...counts }, "Statement imported");

  return { outcome: "completed", imported: counts.imported };
}
