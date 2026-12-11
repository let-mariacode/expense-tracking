import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { wallets } from "./wallets.js";

export const IMPORT_FORMATS = ["privatbank", "revolut", "wise", "generic"] as const;

export const IMPORT_FILE_KINDS = ["csv", "xlsx", "pdf"] as const;

export const IMPORT_STATUSES = ["pending", "processing", "completed", "failed"] as const;

export const IMPORT_ROW_STATUSES = ["imported", "duplicate", "skipped", "error"] as const;

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/** PostgreSQL bytea as a Buffer (PGlite hands back a Uint8Array). */
const bytes = customType<{ data: Buffer; driverData: Uint8Array | Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => value,
  fromDriver: (value) => Buffer.from(value),
});

/** One cell of a bank statement as read from the file; money stays a string. */
export type RawCell = string | number | boolean | null;

/**
 * One uploaded statement. The file itself is kept only until it has been
 * parsed (file_content is set to NULL then, whatever the outcome), see
 * docs/phase-4-statement-import.md.
 */
export const imports = pgTable(
  "imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    walletId: uuid("wallet_id")
      .notNull()
      .references(() => wallets.id),
    format: text("format", { enum: IMPORT_FORMATS }).notNull(),
    fileKind: text("file_kind", { enum: IMPORT_FILE_KINDS }).notNull(),
    /** Only for the owner's reference; never used to decide anything. */
    originalFilename: text("original_filename").notNull(),
    fileSize: integer("file_size").notNull(),
    /** Column mapping of the generic format. */
    mapping: jsonb("mapping").$type<Record<string, unknown>>(),
    /** Uploaded bytes, waiting for the background job. NULL once parsed. */
    fileContent: bytes("file_content"),
    status: text("status", { enum: IMPORT_STATUSES }).notNull().default("pending"),
    /** File-level failure (unreadable file, wrong format). */
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    totalRows: integer("total_rows").notNull().default(0),
    importedCount: integer("imported_count").notNull().default(0),
    duplicatesSkipped: integer("duplicates_skipped").notNull().default(0),
    /** Rows that are not transactions to import (pending or reverted payments, zero amounts). */
    skippedCount: integer("skipped_count").notNull().default(0),
    errorCount: integer("error_count").notNull().default(0),
    createdAt: instant("created_at").notNull().defaultNow(),
    startedAt: instant("started_at"),
    finishedAt: instant("finished_at"),
  },
  (t) => [
    index("imports_user_created_idx").on(t.userId, t.createdAt),
    index("imports_wallet_idx").on(t.walletId),
    check("imports_format_valid", sql`${t.format} IN ('privatbank', 'revolut', 'wise', 'generic')`),
    check("imports_file_kind_valid", sql`${t.fileKind} IN ('csv', 'xlsx', 'pdf')`),
    check(
      "imports_status_valid",
      sql`${t.status} IN ('pending', 'processing', 'completed', 'failed')`,
    ),
    check(
      "imports_counts_valid",
      sql`${t.totalRows} >= 0 AND ${t.importedCount} >= 0 AND ${t.duplicatesSkipped} >= 0 AND ${t.skippedCount} >= 0 AND ${t.errorCount} >= 0`,
    ),
  ],
);

/**
 * The outcome of every data row of an import, with the raw bank data of the
 * row. `raw` is cleared after 90 days (Q16); the status, the row number and
 * the error stay.
 */
export const importRows = pgTable(
  "import_rows",
  {
    importId: uuid("import_id")
      .notNull()
      .references(() => imports.id, { onDelete: "cascade" }),
    /** 1-based row number in the file, as a spreadsheet program shows it. */
    rowNumber: integer("row_number").notNull(),
    status: text("status", { enum: IMPORT_ROW_STATUSES }).notNull(),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    raw: jsonb("raw").$type<RawCell[]>(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "import_rows_pk", columns: [t.importId, t.rowNumber] }),
    index("import_rows_raw_retention_idx")
      .on(t.createdAt)
      .where(sql`${t.raw} IS NOT NULL`),
    check(
      "import_rows_status_valid",
      sql`${t.status} IN ('imported', 'duplicate', 'skipped', 'error')`,
    ),
    check("import_rows_row_number_positive", sql`${t.rowNumber} >= 1`),
  ],
);

export type ImportRow = typeof imports.$inferSelect;
export type NewImportRow = typeof imports.$inferInsert;
export type ImportRowRecord = typeof importRows.$inferSelect;
export type NewImportRowRecord = typeof importRows.$inferInsert;
