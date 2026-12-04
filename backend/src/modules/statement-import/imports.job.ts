import { z } from "zod";
import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { createImportsRepository } from "./imports.repository.js";
import { processImport } from "./imports.processor.js";

export const PROCESS_IMPORT_JOB = "statement-import.process";

export const IMPORT_RETENTION_JOB = "statement-import.retention";

/** Raw bank data of imported rows is kept this long (Q16, decided 2026-12-04). */
export const RAW_DATA_RETENTION_DAYS = 90;

/** An upload that has not been processed by then is failed and its file dropped. */
export const UNFINISHED_IMPORT_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;

const DAY_MS = 24 * HOUR_MS;

/** Daily at 03:30 UTC. */
export const importRetentionSchedule: RecurringJob = {
  schedulerId: "statement-import.retention.daily",
  queue: QUEUES.maintenance,
  jobName: IMPORT_RETENTION_JOB,
  data: {},
  repeat: { pattern: "30 3 * * *", tz: "UTC" },
};

/**
 * Parses and imports one uploaded statement. Job data is the import id only:
 * the file and its rows stay in the database, never in Redis. A file-level
 * failure is stored on the import, not thrown, because retrying cannot help;
 * a database or other transient error is thrown and retried (the processor is
 * safe to run again).
 */
export function processImportJob(deps: {
  db: Database;
  /** Runs after rows were imported, for example to ask for the exchange rates of their days. */
  afterImport?: (importId: string) => Promise<void>;
}): RegisteredJob {
  return defineJob({
    name: PROCESS_IMPORT_JOB,
    schema: z.object({ importId: z.uuid() }).strict(),

    async handle({ importId }, { logger }) {
      const result = await processImport(deps.db, importId, logger);

      if (result.outcome === "completed" && result.imported > 0) {
        try {
          await deps.afterImport?.(importId);
        } catch (err) {
          // The hourly rates job picks the rows up anyway.
          logger.warn(
            { importId, err: { message: (err as Error).message } },
            "Follow-up after import failed",
          );
        }
      }

      return result;
    },
  });
}

/**
 * Retention of statement data: clears raw bank data older than 90 days (the
 * row outcomes and errors stay), fails imports whose job never finished, and
 * drops any uploaded file still held by a finished import. Idempotent.
 */
export function importRetentionJob(deps: { db: Database; now?: () => Date }): RegisteredJob {
  const now = deps.now ?? (() => new Date());

  return defineJob({
    name: IMPORT_RETENTION_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      const repo = createImportsRepository(deps.db);
      const at = now().getTime();

      const rawCleared = await repo.clearRawBefore(new Date(at - RAW_DATA_RETENTION_DAYS * DAY_MS));
      const expired = await repo.expireUnfinished(new Date(at - UNFINISHED_IMPORT_HOURS * HOUR_MS));
      const filesDropped = await repo.dropFinishedFiles();

      logger.info({ rawCleared, expired, filesDropped }, "Import retention done");

      return { rawCleared, expired, filesDropped };
    },
  });
}
