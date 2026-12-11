import type { Queue, Worker } from "bullmq";
import type { AlertSink } from "../infrastructure/jobs/alerts.js";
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
import type { MonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import type { CategoryClassifier } from "../modules/categorization/classifier.js";
import {
  CATEGORIZE_JOB,
  categorizeJob,
  categorizeSchedule,
} from "../modules/categorization/job.js";
import {
  monobankRetentionJob,
  monobankRetentionSchedule,
  monobankSyncJob,
  monobankSyncSchedule,
} from "../modules/bank-integrations/monobank/jobs.js";
import {
  importRetentionJob,
  importRetentionSchedule,
  processImportJob,
} from "../modules/statement-import/imports.job.js";
import {
  SYNC_NBU_RATES_JOB,
  syncNbuRatesJob,
  syncNbuRatesSchedule,
} from "../modules/currencies/exchange-rates.job.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService, type RatesService } from "../modules/currencies/rates.service.js";
import { createMonobankProvider } from "../modules/currencies/providers/monobank.provider.js";
import { createNbuProvider } from "../modules/currencies/providers/nbu.provider.js";
import { accountPurgeJob, accountPurgeSchedule } from "../modules/users/account-deletion.job.js";
import {
  refreshTokenCleanupJob,
  refreshTokenCleanupSchedule,
} from "../modules/auth/refresh-token-cleanup.job.js";

/** Every recurring job. Upserted on each worker start. */
export const RECURRING_JOBS: readonly RecurringJob[] = [
  refreshTokenCleanupSchedule,
  accountPurgeSchedule,
  syncNbuRatesSchedule,
  importRetentionSchedule,
  monobankRetentionSchedule,
  categorizeSchedule,
];

export interface WorkerApp {
  queues: ReadonlyMap<QueueName, Queue>;
  workers: readonly Worker[];
  /** Stops taking new jobs, waits for running ones, then closes the connections. */
  close(): Promise<void>;
}

/** Opens the queues, registers the recurring jobs and starts the workers. */
export async function startWorkerApp(
  deps: {
    db: Database;
    logger: Logger;
    now?: () => Date;
    ratesService?: RatesService;
    monobank?: MonobankSetup | undefined;
    /** The model layer of categorization; without it only the local layers run. */
    classifier?: CategoryClassifier | undefined;
    /** Told when a job has failed for good. */
    alert?: AlertSink | undefined;
  },
  settings: QueueSettings,
): Promise<WorkerApp> {
  const maintenance = createQueue(QUEUES.maintenance, settings);
  const rates = createQueue(QUEUES.rates, settings);
  const imports = createQueue(QUEUES.imports, settings);

  const monobank = createQueue(QUEUES.monobank, settings);

  const categorization = createQueue(QUEUES.categorization, settings);

  const queues = new Map<QueueName, Queue>([
    [QUEUES.categorization, categorization],
    [QUEUES.monobank, monobank],
    [QUEUES.maintenance, maintenance],
    [QUEUES.rates, rates],
    [QUEUES.imports, imports],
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

  // The sync tick runs only when the integration is configured.
  await upsertRecurringJobs(
    queues,
    deps.monobank ? [...RECURRING_JOBS, monobankSyncSchedule] : RECURRING_JOBS,
  );

  const workers = [
    createWorker(
      QUEUES.maintenance,
      [
        refreshTokenCleanupJob({ db: deps.db, ...(deps.now ? { now: deps.now } : {}) }),
        accountPurgeJob({ db: deps.db, ...(deps.now ? { now: deps.now } : {}) }),
        importRetentionJob({ db: deps.db, ...(deps.now ? { now: deps.now } : {}) }),
        monobankRetentionJob({ db: deps.db, now: deps.now }),
      ],
      { ...settings, logger: deps.logger, alert: deps.alert },
    ),
    createWorker(
      QUEUES.rates,
      [syncNbuRatesJob({ db: deps.db, ratesService, ...(deps.now ? { now: deps.now } : {}) })],
      { ...settings, logger: deps.logger, alert: deps.alert },
    ),
    createWorker(
      QUEUES.imports,
      [
        processImportJob({
          db: deps.db,
          // Imported rows of past days need their NBU rates: ask for a rates run now
          // instead of waiting for the next hourly one.
          afterImport: async () => {
            await rates.add(SYNC_NBU_RATES_JOB, {});
            await categorization.add(CATEGORIZE_JOB, {});
          },
        }),
      ],
      { ...settings, logger: deps.logger, alert: deps.alert, concurrency: 2 },
    ),
  ];

  // After the others: tests rely on the maintenance worker being first.
  workers.push(
    createWorker(
      QUEUES.categorization,
      [categorizeJob({ db: deps.db, classifier: deps.classifier })],
      { ...settings, logger: deps.logger, alert: deps.alert },
    ),
  );

  if (deps.monobank) {
    workers.push(
      createWorker(
        QUEUES.monobank,
        [
          monobankSyncJob({
            db: deps.db,
            ...deps.monobank,
            now: deps.now,
            afterImport: async () => {
              await rates.add(SYNC_NBU_RATES_JOB, {});
            },
          }),
        ],
        { ...settings, logger: deps.logger, alert: deps.alert },
      ),
    );
  }

  return {
    queues,
    workers,

    async close() {
      await Promise.all(workers.map((worker) => worker.close()));
      await Promise.all([...queues.values()].map((queue) => queue.close()));
    },
  };
}
