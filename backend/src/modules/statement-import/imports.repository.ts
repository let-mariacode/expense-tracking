import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  sql,
} from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  importRows,
  imports,
  users,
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

const { fileContent: _fileContent, mapping: _mapping, ...publicColumns } = getTableColumns(imports);

const owned = (userId: string, id: string) => and(eq(imports.userId, userId), eq(imports.id, id));

export interface PossibleDuplicate {
  newId: string;
  newDescription: string;
  existingId: string;
  existingDescription: string;
  occurredAt: Date;
  amount: string;
  currency: string;
}

export const POSSIBLE_DUPLICATES_LISTED = 50;

export function createImportsRepository(db: Database) {
  return {
    async findPossibleDuplicates(
      userId: string,
      importId: string,
    ): Promise<{ total: number; items: PossibleDuplicate[] }> {
      const result = (await db.execute(sql`
        SELECT
          count(*) OVER ()::int AS total,
          n.id AS new_id,
          n.description AS new_description,
          o.id AS existing_id,
          o.description AS existing_description,
          n.occurred_at AS occurred_at,
          n.settlement_amount::text AS amount,
          n.settlement_currency AS currency
        FROM transactions n
        JOIN users u ON u.id = n.user_id
        JOIN transactions o
          ON o.user_id = n.user_id
         AND o.wallet_id = n.wallet_id
         AND o.id <> n.id
         AND o.deleted_at IS NULL
         AND o.batch_id IS DISTINCT FROM n.batch_id
         AND o.settlement_amount = n.settlement_amount
         AND o.settlement_currency = n.settlement_currency
         -- Between statements the same text is matched by deduplication; an entry made by hand is not.
         AND (o.source = 'manual' OR o.normalized_description <> n.normalized_description)
         AND (
           abs(extract(epoch FROM (o.occurred_at - n.occurred_at))) <= 60
           -- The time of a hand entry is approximate, so its day is enough.
           OR (
             o.source = 'manual'
             AND (n.occurred_at AT TIME ZONE u.timezone)::date = (o.occurred_at AT TIME ZONE u.timezone)::date
           )
           OR (
             (n.occurred_at AT TIME ZONE u.timezone)::date = (o.occurred_at AT TIME ZONE u.timezone)::date
             AND (
               (n.occurred_at AT TIME ZONE u.timezone)::time = time '00:00:00'
               OR (o.occurred_at AT TIME ZONE u.timezone)::time = time '00:00:00'
             )
           )
         )
        WHERE n.user_id = ${userId}
          AND n.batch_id = ${importId}
          AND n.deleted_at IS NULL
        ORDER BY n.occurred_at, n.id, o.id
        LIMIT ${POSSIBLE_DUPLICATES_LISTED}
      `)) as unknown as {
        rows: {
          total: number;
          new_id: string;
          new_description: string;
          existing_id: string;
          existing_description: string;
          occurred_at: string | Date;
          amount: string;
          currency: string;
        }[];
      };

      return {
        total: result.rows[0]?.total ?? 0,
        items: result.rows.map((row) => ({
          newId: row.new_id,
          newDescription: row.new_description,
          existingId: row.existing_id,
          existingDescription: row.existing_description,
          occurredAt: new Date(row.occurred_at),
          amount: row.amount,
          currency: row.currency,
        })),
      };
    },

    /** Holds the account until the transaction ends, so that its uploads are counted in turn. */
    async lockUser(userId: string): Promise<void> {
      await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    },

    /** What an account has uploaded since `since`, and what is still waiting to be read. */
    async usage(
      userId: string,
      since: Date,
    ): Promise<{ recent: number; unfinished: number; storedBytes: number }> {
      const unfinished = sql`${imports.status} IN ('pending', 'processing')`;

      const [row] = await db
        .select({
          recent: sql<number>`count(*) FILTER (WHERE ${gte(imports.createdAt, since)})::int`,
          unfinished: sql<number>`count(*) FILTER (WHERE ${unfinished})::int`,
          storedBytes: sql<number>`coalesce(sum(${imports.fileSize}) FILTER (WHERE ${imports.fileContent} IS NOT NULL), 0)::int`,
        })
        .from(imports)
        .where(eq(imports.userId, userId));

      return row ?? { recent: 0, unfinished: 0, storedBytes: 0 };
    },

    async insert(values: NewImportRow): Promise<ImportRow> {
      const [row] = await db.insert(imports).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    async find(userId: string, id: string) {
      const [row] = await db.select(publicColumns).from(imports).where(owned(userId, id)).limit(1);

      return row;
    },

    list(userId: string, limit: number) {
      return db
        .select(publicColumns)
        .from(imports)
        .where(eq(imports.userId, userId))
        .orderBy(desc(imports.createdAt), desc(imports.id))
        .limit(limit);
    },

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

    async claim(id: string) {
      const [row] = await db
        .update(imports)
        .set({ status: "processing", startedAt: sql`coalesce(${imports.startedAt}, now())` })
        .where(and(eq(imports.id, id), inArray(imports.status, ["pending", "processing"])))
        .returning();

      return row;
    },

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

    async clearRawBefore(cutoff: Date): Promise<number> {
      const rows = await db
        .update(importRows)
        .set({ raw: null })
        .where(and(isNotNull(importRows.raw), lt(importRows.createdAt, cutoff)))
        .returning({ importId: importRows.importId });

      return rows.length;
    },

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
