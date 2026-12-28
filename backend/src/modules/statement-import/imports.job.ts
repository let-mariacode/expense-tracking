import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { DAY_MS } from "../../shared/time/day.js";

import { processImport } from "./imports.processor.js";
import { createImportsRepository } from "./imports.repository.js";

export const PROCESS_IMPORT_JOB = "statement-import.process";

export const IMPORT_RETENTION_JOB = "statement-import.retention";

export const RAW_DATA_RETENTION_DAYS = 90;

export const UNFINISHED_IMPORT_HOURS = 24;

const HOUR_MS = 60 * 60 * 1000;

export const importRetentionSchedule: RecurringJob = {
  schedulerId: "statement-import.retention.daily",
  queue: QUEUES.maintenance,
  jobName: IMPORT_RETENTION_JOB,
  data: {},
  repeat: { pattern: "30 3 * * *", tz: "UTC" },
};

export function processImportJob(deps: {
  db: Database;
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
