import type { Queue, Worker } from "bullmq";
import type { Logger } from "pino";
import type { Database } from "../infrastructure/database/client.js";
import { QUEUES, type QueueName } from "../infrastructure/jobs/jobs.js";
import {
  createQueue,
  createWorker,
  upsertRecurringJobs,
  type QueueSettings,
  type RecurringJob,
} from "../infrastructure/jobs/runtime.js";
import { syncNbuRatesJob, syncNbuRatesSchedule } from "../modules/currencies/exchange-rates.job.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService, type RatesService } from "../modules/currencies/rates.service.js";
import { createMonobankProvider } from "../modules/currencies/providers/monobank.provider.js";
import { createNbuProvider } from "../modules/currencies/providers/nbu.provider.js";
import {
  refreshTokenCleanupJob,
  refreshTokenCleanupSchedule,
} from "../modules/auth/refresh-token-cleanup.job.js";

/** Every recurring job. Upserted on each worker start. */
export const RECURRING_JOBS: readonly RecurringJob[] = [
  refreshTokenCleanupSchedule,
  syncNbuRatesSchedule,
];

export interface WorkerApp {
  queues: ReadonlyMap<QueueName, Queue>;
  workers: readonly Worker[];
  /** Stops taking new jobs, waits for running ones, then closes the connections. */
  close(): Promise<void>;
}

/** Opens the queues, registers the recurring jobs and starts the workers. */
export async function startWorkerApp(
  deps: { db: Database; logger: Logger; now?: () => Date; ratesService?: RatesService },
  settings: QueueSettings,
): Promise<WorkerApp> {
  const maintenance = createQueue(QUEUES.maintenance, settings);
  const rates = createQueue(QUEUES.rates, settings);

  const queues = new Map<QueueName, Queue>([
    [QUEUES.maintenance, maintenance],
    [QUEUES.rates, rates],
  ]);

  // The job only needs the stored (historical) rates, so it has no Redis cache.
  const ratesService =
    deps.ratesService ??
    createRatesService({
      db: deps.db,
      historical: createNbuProvider(),
      current: createMonobankProvider(),
      cache: createRateCache(undefined, deps.logger),
      logger: deps.logger,
      ...(deps.now ? { now: deps.now } : {}),
    });

  await upsertRecurringJobs(queues, RECURRING_JOBS);

  const workers = [
    createWorker(
      QUEUES.maintenance,
      [refreshTokenCleanupJob({ db: deps.db, ...(deps.now ? { now: deps.now } : {}) })],
      { ...settings, logger: deps.logger },
    ),
    createWorker(
      QUEUES.rates,
      [syncNbuRatesJob({ db: deps.db, ratesService, ...(deps.now ? { now: deps.now } : {}) })],
      { ...settings, logger: deps.logger },
    ),
  ];

  return {
    queues,
    workers,

    async close() {
      await Promise.all(workers.map((worker) => worker.close()));
      await Promise.all([...queues.values()].map((queue) => queue.close()));
    },
  };
}
