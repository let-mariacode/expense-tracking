import { z } from "zod";
import {
  IMPORT_FILE_KINDS,
  IMPORT_FORMATS,
  IMPORT_ROW_STATUSES,
  IMPORT_STATUSES,
  type ImportRow,
} from "../../infrastructure/database/schema/index.js";

/** The form fields of POST /transactions/import, besides the file. */
export const importFieldsSchema = z.object({
  wallet_id: z.uuid(),
  bank_format: z.enum(IMPORT_FORMATS),
});

export const importRowsQuerySchema = z.object({
  status: z.enum(IMPORT_ROW_STATUSES).optional(),
  after: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .describe("The last row number of the previous page"),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const listImportsQuerySchema = z.object({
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
