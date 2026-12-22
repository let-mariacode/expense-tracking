import { z } from "zod";

import type { Database } from "../../infrastructure/database/client.js";
import { defineJob, QUEUES, type RegisteredJob } from "../../infrastructure/jobs/jobs.js";
import type { RecurringJob } from "../../infrastructure/jobs/runtime.js";
import {
  createNotificationsRepository,
  notifySafely,
} from "../notifications/notifications.repository.js";

import { createExchangeRatesRepository, kyivDate } from "./exchange-rates.repository.js";
import type { RatesService } from "./rates.service.js";

export const SYNC_NBU_RATES_JOB = "currencies.sync-nbu-rates";

export const MAX_DATES_PER_RUN = 50;

export const MAX_REQUESTED_DATES = 5000;

export const syncNbuRatesSchedule: RecurringJob = {
  schedulerId: "currencies.sync-nbu-rates.hourly",
  queue: QUEUES.rates,
  jobName: SYNC_NBU_RATES_JOB,
  data: {},
  repeat: { pattern: "5 * * * *", tz: "UTC" },
};

export function syncNbuRatesJob(deps: {
  db: Database;
  ratesService: RatesService;
  now?: () => Date;
}): RegisteredJob {
  const now = deps.now ?? (() => new Date());

  const repo = createExchangeRatesRepository(deps.db);

  return defineJob({
    name: SYNC_NBU_RATES_JOB,
    // `dates`: days a request left for the background; without them, the scheduled sweep.
    schema: z.object({ dates: z.array(z.iso.date()).max(MAX_REQUESTED_DATES).optional() }).strict(),

    async handle(data, { logger }) {
      const today = kyivDate(now());

      const dates = data.dates ?? [today, ...(await repo.datesMissingRates(MAX_DATES_PER_RUN))];

      let failed = 0;
      let todayFetched = false;

      for (const date of new Set(dates)) {
        try {
          await deps.ratesService.ensureDay(date);

          if (date === today) todayFetched = true;
        } catch (err) {
          failed += 1;

          logger.warn({ date, err: { message: (err as Error).message } }, "NBU fetch failed");
        }
      }

      const linked = await repo.linkTransactions();

      if (todayFetched && !data.dates) {
        await notifySafely(logger, () =>
          createNotificationsRepository(deps.db).addRatesUpdated(today),
        );
      }

      logger.info({ dates: new Set(dates).size, failed, linked }, "Synced NBU rates");

      if (failed > 0) throw new Error(`NBU rates could not be fetched for ${failed} date(s)`);

      return { linked };
    },
  });
}
