import { z } from "zod";

import {
  IMPORT_FILE_KINDS,
  IMPORT_FORMATS,
  IMPORT_ROW_STATUSES,
  IMPORT_STATUSES,
  type ImportRow,
} from "../../infrastructure/database/schema/index.js";

import { PREVIEW_MISMATCHES, type PdfPreview } from "./pdf-table/preview.js";

export const importFieldsSchema = z.object({
  wallet_id: z.uuid(),
  bank_format: z.enum(IMPORT_FORMATS),
});

export const previewFieldsSchema = z.object({
  wallet_id: z.uuid(),
  header_line: z.coerce.number().int().min(1).max(2000).optional(),
});

const previewTransactionSchema = z.object({
  occurred_at: z.iso.datetime(),
  amount: z.string(),
  currency: z.string(),
  settlement_amount: z.string(),
  description: z.string(),
});

export const previewResponseSchema = z.object({
  lines: z
    .array(z.array(z.string()))
    .describe("The first text lines of the file, to choose the header among them"),
  header_line: z.number().int().nullable().describe("1-based; null when no header was found"),
  columns: z.array(z.string()),
  mapping: z
    .record(z.string(), z.unknown())
    .nullable()
    .describe("Send it back with the import; null when a needed column was not recognized"),
  template_used: z.boolean().describe("The mapping was saved from an earlier statement"),
  rows: z.array(
    z.object({
      row_number: z.number().int(),
      cells: z.array(z.string()),
      transaction: previewTransactionSchema.nullable(),
      error: z.object({ code: z.string(), message: z.string() }).nullable(),
    }),
  ),
  total_rows: z.number().int(),
  error_count: z.number().int(),
  balance: z.object({
    checked: z.number().int().describe("Pairs of neighbouring rows compared"),
    mismatch_count: z.number().int(),
    mismatches: z.array(
      z.object({ row_number: z.number().int(), expected: z.string(), actual: z.string() }),
    ),
  }),
});

export function toPreviewResponse(preview: PdfPreview): z.infer<typeof previewResponseSchema> {
  return {
    lines: preview.lines,
    header_line: preview.headerLine,
    columns: preview.columns,
    mapping: preview.mapping,
    template_used: preview.templateUsed,
    rows: preview.rows.map(({ rowNumber, cells, outcome }) => ({
      row_number: rowNumber,
      cells,
      transaction:
        outcome?.kind === "transaction"
          ? {
              occurred_at: outcome.transaction.occurredAt.toISOString(),
              amount: outcome.transaction.amount,
              currency: outcome.transaction.currency,
              settlement_amount: outcome.transaction.settlementAmount,
              description: outcome.transaction.description,
            }
          : null,
      error:
        outcome && outcome.kind !== "transaction"
          ? { code: outcome.code, message: outcome.message }
          : null,
    })),
    total_rows: preview.totalRows,
    error_count: preview.errorCount,
    balance: {
      checked: preview.balance.checked,
      mismatch_count: preview.balance.mismatches.length,
      mismatches: preview.balance.mismatches
        .slice(0, PREVIEW_MISMATCHES)
        .map(({ rowNumber, expected, actual }) => ({ row_number: rowNumber, expected, actual })),
    },
  };
}

export const importRowsQuerySchema = z.strictObject({
  status: z.enum(IMPORT_ROW_STATUSES).optional(),
  after: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .describe("The last row number of the previous page"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const listImportsQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const importErrorSchema = z.object({
  row_number: z.number().int().describe("Row number in the file, as a spreadsheet shows it"),
  code: z.string(),
  message: z.string(),
});

export const importResponseSchema = z.object({
  id: z.uuid(),
  wallet_id: z.uuid(),
  bank_format: z.enum(IMPORT_FORMATS),
  file_kind: z.enum(IMPORT_FILE_KINDS),
  original_filename: z.string(),
  file_size: z.number().int(),
  status: z
    .enum(IMPORT_STATUSES)
    .describe("pending and processing: poll again; completed and failed are final"),
  error: z
    .object({ code: z.string(), message: z.string() })
    .nullable()
    .describe("Why the whole import failed (unreadable file, wrong format)"),
  total_rows: z.number().int().describe("Data rows read: imported + duplicates + skipped + errors"),
  imported_count: z.number().int(),
  duplicates_skipped: z.number().int(),
  skipped_count: z
    .number()
    .int()
    .describe("Rows that are not transactions to import, for example pending payments"),
  error_count: z.number().int(),
  created_at: z.iso.datetime(),
  started_at: z.iso.datetime().nullable(),
  finished_at: z.iso.datetime().nullable(),
});

export const possibleDuplicateSchema = z.object({
  transaction_id: z.uuid().describe("The row this import stored"),
  existing_transaction_id: z.uuid().describe("The row that was already there"),
  description: z.string().describe("Description of the new row"),
  existing_description: z.string(),
  occurred_at: z.iso.datetime(),
  amount: z.string().describe("Settlement amount, a decimal string"),
  currency: z.string(),
});

export const importDetailResponseSchema = importResponseSchema.extend({
  possible_duplicates_count: z
    .number()
    .int()
    .describe(
      "Rows this import stored that match a row from another source in wallet, amount, currency and time but not in description. A warning only: nothing is skipped",
    ),
  possible_duplicates: z.array(possibleDuplicateSchema).describe("The first of them"),
  errors: z
    .array(importErrorSchema)
    .describe("The first rows that failed; see the rows endpoint for all"),
  errors_truncated: z.boolean(),
});

export const importRowResponseSchema = z.object({
  row_number: z.number().int(),
  status: z.enum(IMPORT_ROW_STATUSES),
  code: z.string().nullable(),
  message: z.string().nullable(),
});

type PublicImport = Omit<ImportRow, "fileContent" | "mapping">;

export function toImportResponse(row: PublicImport): z.infer<typeof importResponseSchema> {
  return {
    id: row.id,
    wallet_id: row.walletId,
    bank_format: row.format,
    file_kind: row.fileKind,
    original_filename: row.originalFilename,
    file_size: row.fileSize,
    status: row.status,
    error: row.errorCode ? { code: row.errorCode, message: row.errorMessage ?? "" } : null,
    total_rows: row.totalRows,
    imported_count: row.importedCount,
    duplicates_skipped: row.duplicatesSkipped,
    skipped_count: row.skippedCount,
    error_count: row.errorCount,
    created_at: row.createdAt.toISOString(),
    started_at: row.startedAt?.toISOString() ?? null,
    finished_at: row.finishedAt?.toISOString() ?? null,
  };
}
