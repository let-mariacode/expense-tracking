import { z } from "zod";
import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { createUsersRepository } from "./users.repository.js";

export const ACCOUNT_PURGE_JOB = "users.purge-deleted";

/** How long a deleted account can still be restored by logging in. */
export const ACCOUNT_DELETION_GRACE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Daily at 03:45 UTC. */
export const accountPurgeSchedule: RecurringJob = {
  schedulerId: "users.purge-deleted.daily",
  queue: QUEUES.maintenance,
  jobName: ACCOUNT_PURGE_JOB,
  data: {},
  repeat: { pattern: "45 3 * * *", tz: "UTC" },
};

/** Deletes accounts whose grace period is over. Idempotent: a second run finds none. */
export function accountPurgeJob(deps: { db: Database; now?: () => Date }): RegisteredJob {
  const now = deps.now ?? (() => new Date());

  return defineJob({
    name: ACCOUNT_PURGE_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      const cutoff = new Date(now().getTime() - ACCOUNT_DELETION_GRACE_DAYS * DAY_MS);
      const deleted = await createUsersRepository(deps.db).purgeDeletedBefore(cutoff);

      logger.info({ deleted }, "Purged deleted accounts");

      return { deleted };
    },
  });
}
