import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { DAY_MS } from "../../shared/time/day.js";

import { createRefreshTokensRepository } from "./refresh-tokens.repository.js";

export const REFRESH_TOKEN_CLEANUP_JOB = "auth.refresh-token-cleanup";

export const REFRESH_TOKEN_RETENTION_DAYS = 7;

export const refreshTokenCleanupSchedule: RecurringJob = {
  schedulerId: "auth.refresh-token-cleanup.daily",
  queue: QUEUES.maintenance,
  jobName: REFRESH_TOKEN_CLEANUP_JOB,
  data: {},
  repeat: { pattern: "15 3 * * *", tz: "UTC" },
};

export function refreshTokenCleanupJob(deps: { db: Database; now?: () => Date }): RegisteredJob {
  const now = deps.now ?? (() => new Date());

  return defineJob({
    name: REFRESH_TOKEN_CLEANUP_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      const at = now();
      const cutoff = new Date(at.getTime() - REFRESH_TOKEN_RETENTION_DAYS * DAY_MS);

      const deleted = await createRefreshTokensRepository(deps.db).deleteStale({ now: at, cutoff });

      logger.info({ deleted }, "Deleted stale refresh tokens");

      return { deleted };
    },
  });
}
