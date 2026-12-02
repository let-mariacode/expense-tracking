import { z } from "zod";
import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import { createExchangeRatesRepository, kyivDate } from "./exchange-rates.repository.js";
import type { RatesService } from "./rates.service.js";

export const SYNC_NBU_RATES_JOB = "currencies.sync-nbu-rates";

/** Dates fetched per run; the rest follow on the next runs. */
export const MAX_DATES_PER_RUN = 50;

/** Hourly, at minute 5. Cheap when there is nothing to do: one query. */
export const syncNbuRatesSchedule: RecurringJob = {
  schedulerId: "currencies.sync-nbu-rates.hourly",
  queue: QUEUES.rates,
  jobName: SYNC_NBU_RATES_JOB,
  data: {},
  repeat: { pattern: "5 * * * *", tz: "UTC" },
};

/**
 * Stores the NBU rates of today and of every past day that has transactions in
 * a foreign currency but no stored rates, then links those transactions to the
 * rate of their currency and day (Q9). Idempotent: stored rates are never
 * replaced, and linking only touches transactions that have no rate yet. If
 * the NBU is unreachable for some day the job fails after doing the rest, so
 * the queue retries it with backoff.
 */
export function syncNbuRatesJob(deps: {
  db: Database;
  ratesService: RatesService;
  now?: () => Date;
}): RegisteredJob {
  const now = deps.now ?? (() => new Date());
  const repo = createExchangeRatesRepository(deps.db);

  return defineJob({
    name: SYNC_NBU_RATES_JOB,
    schema: z.object({}).strict(),

    async handle(_data, { logger }) {
      const today = kyivDate(now());
      const dates = [today, ...(await repo.datesMissingRates(MAX_DATES_PER_RUN))];

      let failed = 0;

      for (const date of new Set(dates)) {
        try {
          await deps.ratesService.ensureDay(date);
        } catch (err) {
          failed += 1;

          logger.warn({ date, err: { message: (err as Error).message } }, "NBU fetch failed");
        }
      }

      const linked = await repo.linkTransactions();

      logger.info({ dates: new Set(dates).size, failed, linked }, "Synced NBU rates");

      if (failed > 0) throw new Error(`NBU rates could not be fetched for ${failed} date(s)`);

      return { linked };
    },
  });
}
