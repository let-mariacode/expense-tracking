import { z } from "zod";
import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { createRefreshTokensRepository } from "./refresh-tokens.repository.js";

export const REFRESH_TOKEN_CLEANUP_JOB = "auth.refresh-token-cleanup";

/**
 * How long dead tokens are kept after they expire or their family is revoked,
 * so recent sessions can still be inspected when investigating an incident.
 */
export const REFRESH_TOKEN_RETENTION_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Daily at 03:15 UTC. */
export const refreshTokenCleanupSchedule: RecurringJob = {
  schedulerId: "auth.refresh-token-cleanup.daily",
  queue: QUEUES.maintenance,
  jobName: REFRESH_TOKEN_CLEANUP_JOB,
  data: {},
  repeat: { pattern: "15 3 * * *", tz: "UTC" },
};

/** Deletes stale refresh tokens. Idempotent: a second run finds nothing left to delete. */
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
