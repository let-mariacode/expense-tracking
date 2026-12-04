import { and, asc, desc, eq, getTableColumns, gt, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  importRows,
  imports,
  type ImportRow,
  type ImportRowRecord,
  type NewImportRow,
  type NewImportRowRecord,
} from "../../infrastructure/database/schema/index.js";

type ImportRowStatus = ImportRowRecord["status"];

export interface ImportCounts {
  total: number;
  imported: number;
  duplicates: number;
  skipped: number;
  errors: number;
}

/** The import record without the uploaded bytes, which only the job reads. */
const { fileContent: _fileContent, mapping: _mapping, ...publicColumns } = getTableColumns(imports);

const owned = (userId: string, id: string) => and(eq(imports.userId, userId), eq(imports.id, id));

export function createImportsRepository(db: Database) {
  return {
    async insert(values: NewImportRow): Promise<ImportRow> {
      const [row] = await db.insert(imports).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    async find(userId: string, id: string) {
      const [row] = await db.select(publicColumns).from(imports).where(owned(userId, id)).limit(1);

      return row;
    },

    /** Newest first. */
    list(userId: string, limit: number) {
      return db
        .select(publicColumns)
        .from(imports)
        .where(eq(imports.userId, userId))
        .orderBy(desc(imports.createdAt), desc(imports.id))
        .limit(limit);
    },

    /** Rows of one import in file order, strictly after `afterRow`. */
    listRows(
      userId: string,
      importId: string,
      filter: {
        status?: ImportRowStatus | undefined;
        afterRow?: number | undefined;
        limit: number;
      },
    ) {
      return db
        .select({
          rowNumber: importRows.rowNumber,
          status: importRows.status,
          errorCode: importRows.errorCode,
          errorMessage: importRows.errorMessage,
        })
        .from(importRows)
        .innerJoin(imports, eq(imports.id, importRows.importId))
        .where(
          and(
            eq(imports.userId, userId),
            eq(importRows.importId, importId),
            filter.status ? eq(importRows.status, filter.status) : undefined,
            filter.afterRow === undefined ? undefined : gt(importRows.rowNumber, filter.afterRow),
          ),
        )
        .orderBy(asc(importRows.rowNumber))
        .limit(filter.limit);
    },

    async markFailedToQueue(id: string): Promise<void> {
      await db
        .update(imports)
        .set({
          status: "failed",
          errorCode: "queue_unavailable",
          errorMessage: "The import could not be queued",
          fileContent: null,
          finishedAt: sql`now()`,
        })
        .where(eq(imports.id, id));
    },

    // The methods below are for the background job and the retention job: they
    // work on an import by id, which came from a job the API created.

    /** Takes the import for processing. Undefined when it is already finished or gone. */
    async claim(id: string) {
      const [row] = await db
        .update(imports)
        .set({ status: "processing", startedAt: sql`coalesce(${imports.startedAt}, now())` })
        .where(and(eq(imports.id, id), inArray(imports.status, ["pending", "processing"])))
        .returning();

      return row;
    },

    /** Records a file-level failure and drops the uploaded bytes. */
    async fail(id: string, error: { code: string; message: string }): Promise<void> {
      await db
        .update(imports)
        .set({
          status: "failed",
          errorCode: error.code,
          errorMessage: error.message,
          fileContent: null,
          finishedAt: sql`now()`,
        })
        .where(eq(imports.id, id));
    },

    /** Stores the rows' outcomes. A row already stored (a retried batch) is left as it was. */
    async insertRows(rows: NewImportRowRecord[]): Promise<void> {
      if (rows.length === 0) return;

      await db.insert(importRows).values(rows).onConflictDoNothing();
    },

    async counts(id: string): Promise<ImportCounts> {
      const [row] = await db
        .select({
          total: sql<number>`count(*)::int`,
          imported: sql<number>`count(*) FILTER (WHERE ${importRows.status} = 'imported')::int`,
          duplicates: sql<number>`count(*) FILTER (WHERE ${importRows.status} = 'duplicate')::int`,
          skipped: sql<number>`count(*) FILTER (WHERE ${importRows.status} = 'skipped')::int`,
          errors: sql<number>`count(*) FILTER (WHERE ${importRows.status} = 'error')::int`,
        })
        .from(importRows)
        .where(eq(importRows.importId, id));

      return row ?? { total: 0, imported: 0, duplicates: 0, skipped: 0, errors: 0 };
    },

    /** Completes the import with its counts and drops the uploaded bytes. */
    async complete(id: string, counts: ImportCounts): Promise<void> {
      await db
        .update(imports)
        .set({
          status: "completed",
          totalRows: counts.total,
          importedCount: counts.imported,
          duplicatesSkipped: counts.duplicates,
          skippedCount: counts.skipped,
          errorCount: counts.errors,
          fileContent: null,
          finishedAt: sql`now()`,
        })
        .where(eq(imports.id, id));
    },

    /** Retention of raw bank data: clears `raw` of rows older than the cutoff. */
    async clearRawBefore(cutoff: Date): Promise<number> {
      const rows = await db
        .update(importRows)
        .set({ raw: null })
        .where(and(isNotNull(importRows.raw), lt(importRows.createdAt, cutoff)))
        .returning({ importId: importRows.importId });

      return rows.length;
    },

    /**
     * Imports whose job never finished: fails them and drops their bytes, so
     * an uploaded file is never kept for more than `cutoff` allows.
     */
    async expireUnfinished(cutoff: Date): Promise<number> {
      const rows = await db
        .update(imports)
        .set({
          status: "failed",
          errorCode: "expired",
          errorMessage: "The import was not processed in time",
          fileContent: null,
          finishedAt: sql`now()`,
        })
        .where(
          and(inArray(imports.status, ["pending", "processing"]), lt(imports.createdAt, cutoff)),
        )
        .returning({ id: imports.id });

      return rows.length;
    },

    /** Safety net: bytes of an import that is already finished. */
    async dropFinishedFiles(): Promise<number> {
      const rows = await db
        .update(imports)
        .set({ fileContent: null })
        .where(
          and(isNotNull(imports.fileContent), inArray(imports.status, ["completed", "failed"])),
        )
        .returning({ id: imports.id });

      return rows.length;
    },

    /** The uploaded bytes, for the job only. */
    async readFile(id: string): Promise<Buffer | null> {
      const [row] = await db
        .select({ content: imports.fileContent })
        .from(imports)
        .where(eq(imports.id, id))
        .limit(1);

      return row?.content ?? null;
    },
  };
}

export type ImportsRepository = ReturnType<typeof createImportsRepository>;
