import type { Queue, Worker } from "bullmq";
import type { Logger } from "pino";

import type { Database } from "../infrastructure/database/client.js";
import type { AlertSink } from "../infrastructure/jobs/alerts.js";
import { QUEUES, type QueueName } from "../infrastructure/jobs/jobs.js";
import {
  createQueue,
  createWorker,
  upsertRecurringJobs,
  type QueueSettings,
  type RecurringJob,
} from "../infrastructure/jobs/runtime.js";
import { codeMailJob, emailChangedMailJob } from "../modules/auth/auth-mail.jobs.js";
import {
  refreshTokenCleanupJob,
  refreshTokenCleanupSchedule,
} from "../modules/auth/refresh-token-cleanup.job.js";
import type { MonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import {
  monobankRetentionJob,
  monobankRetentionSchedule,
  monobankSyncJob,
  monobankSyncSchedule,
} from "../modules/bank-integrations/monobank/jobs.js";
import type { CategoryClassifier } from "../modules/categorization/classifier.js";
import {
  CATEGORIZE_JOB,
  categorizeJob,
  categorizeSchedule,
} from "../modules/categorization/job.js";
import {
  SYNC_NBU_RATES_JOB,
  syncNbuRatesJob,
  syncNbuRatesSchedule,
} from "../modules/currencies/exchange-rates.job.js";
import { createMonobankProvider } from "../modules/currencies/providers/monobank.provider.js";
import { createNbuProvider } from "../modules/currencies/providers/nbu.provider.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService, type RatesService } from "../modules/currencies/rates.service.js";
import type { MailSetup } from "../modules/mail/config.js";
import {
  importRetentionJob,
  importRetentionSchedule,
  processImportJob,
} from "../modules/statement-import/imports.job.js";
import { accountPurgeJob, accountPurgeSchedule } from "../modules/users/account-deletion.job.js";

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
  close(): Promise<void>;
}

export async function startWorkerApp(
  deps: {
    db: Database;
    logger: Logger;
    now?: () => Date;
    ratesService?: RatesService;
    monobank?: MonobankSetup | undefined;
    classifier?: CategoryClassifier | undefined;
    mail?: MailSetup | undefined;
    /** The secret the codes of the letters are hashed with; needed when `mail` is given. */
    codeKey?: string | undefined;
    alert?: AlertSink | undefined;
  },
  settings: QueueSettings,
): Promise<WorkerApp> {
  const maintenance = createQueue(QUEUES.maintenance, settings);
  const rates = createQueue(QUEUES.rates, settings);
  const imports = createQueue(QUEUES.imports, settings);

  const monobank = createQueue(QUEUES.monobank, settings);

  const categorization = createQueue(QUEUES.categorization, settings);

  const mail = createQueue(QUEUES.mail, settings);

  const queues = new Map<QueueName, Queue>([
    [QUEUES.mail, mail],
    [QUEUES.categorization, categorization],
    [QUEUES.monobank, monobank],
    [QUEUES.maintenance, maintenance],
    [QUEUES.rates, rates],
    [QUEUES.imports, imports],
  ]);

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
          afterImport: async () => {
            await rates.add(SYNC_NBU_RATES_JOB, {});
            await categorization.add(CATEGORIZE_JOB, {});
          },
        }),
      ],
      // One file at a time: the memory limit of a reading counts the whole process.
      { ...settings, logger: deps.logger, alert: deps.alert, concurrency: 1 },
    ),
  ];

  workers.push(
    createWorker(
      QUEUES.categorization,
      [categorizeJob({ db: deps.db, classifier: deps.classifier })],
      { ...settings, logger: deps.logger, alert: deps.alert },
    ),
  );

  if (deps.mail) {
    if (!deps.codeKey) throw new Error("A key for the mail codes is required to send mail");
    workers.push(
      createWorker(
        QUEUES.mail,
        [
          codeMailJob({ db: deps.db, mail: deps.mail, codeKey: deps.codeKey, now: deps.now }),
          emailChangedMailJob({ mail: deps.mail }),
        ],
        { ...settings, logger: deps.logger, alert: deps.alert },
      ),
    );
  }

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
