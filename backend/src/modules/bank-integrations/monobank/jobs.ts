import { and, eq, isNotNull, lt, lte } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankIntegrations,
  monobankRawItems,
} from "../../../infrastructure/database/schema/index.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../../infrastructure/jobs/runtime.js";
import { RAW_DATA_RETENTION_DAYS } from "../../statement-import/imports.job.js";
import type { MonobankClient } from "./client.js";
import { runSyncStep } from "./sync.js";
import { checkWebhook } from "./webhook.js";
import type { TokenCipher } from "./token-cipher.js";

export const MONOBANK_SYNC_JOB = "monobank.sync";

export const MONOBANK_RETENTION_JOB = "monobank.retention";

/** A short tick; each connection still makes at most one request per 60 seconds. */
export const monobankSyncSchedule: RecurringJob = {
  schedulerId: "monobank.sync.tick",
  queue: QUEUES.monobank,
  jobName: MONOBANK_SYNC_JOB,
  data: {},
  repeat: { every: 15_000 },
};

/** Daily at 03:45 UTC. */
export const monobankRetentionSchedule: RecurringJob = {
  schedulerId: "monobank.retention.daily",
  queue: QUEUES.maintenance,
  jobName: MONOBANK_RETENTION_JOB,
  data: {},
  repeat: { pattern: "45 3 * * *", tz: "UTC" },
};

/** One sync step for every connection that is due. No tokens or data in the job. */
export function monobankSyncJob(deps: {
  db: Database;
  client: MonobankClient;
  cipher: TokenCipher;
  now?: (() => Date) | undefined;
  /** Where Monobank can reach this API; without it the webhook is not checked. */
  publicBaseUrl?: string | undefined;
  afterImport?: (() => Promise<void>) | undefined;
}): RegisteredJob {
  return defineJob({
    name: MONOBANK_SYNC_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      const due = await deps.db
        .select({ id: monobankIntegrations.id, userId: monobankIntegrations.userId })
        .from(monobankIntegrations)
        .where(
          and(
            eq(monobankIntegrations.status, "active"),
            lte(monobankIntegrations.nextStatementAt, deps.now?.() ?? new Date()),
          ),
        );

      let imported = 0;

      for (const integration of due) {
        await checkWebhook({ ...deps, logger }, integration).catch(() => undefined);

        const result = await runSyncStep({ ...deps, logger }, integration);

        if (result.outcome === "synced") imported += result.imported;
      }

      // The hourly rates job picks the rows up anyway.
      if (imported > 0) await deps.afterImport?.().catch(() => undefined);

      return { imported };
    },
  });
}

/** Clears raw bank data older than 90 days (Q16). */
export function monobankRetentionJob(deps: {
  db: Database;
  now?: (() => Date) | undefined;
}): RegisteredJob {
  return defineJob({
    name: MONOBANK_RETENTION_JOB,
    schema: z.object({}).strict(),

    async handle() {
      const at = (deps.now?.() ?? new Date()).getTime();
      const cutoff = new Date(at - RAW_DATA_RETENTION_DAYS * 24 * 60 * 60 * 1000);

      const cleared = await deps.db
        .update(monobankRawItems)
        .set({ raw: null })
        .where(and(isNotNull(monobankRawItems.raw), lt(monobankRawItems.updatedAt, cutoff)))
        .returning({ walletId: monobankRawItems.walletId });

      return { rawCleared: cleared.length };
    },
  });
}
