import { createDatabase } from "../infrastructure/database/client.js";
import { bullmqConnection, QUEUES } from "../infrastructure/jobs/jobs.js";
import { createQueue } from "../infrastructure/jobs/runtime.js";
import { closeRedis, createRedisClient } from "../infrastructure/redis/client.js";
import { PASSWORD_RESET_MAIL_JOB } from "../modules/auth/password-reset.job.js";
import { createMonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import { MONOBANK_SYNC_JOB } from "../modules/bank-integrations/monobank/jobs.js";
import { CATEGORIZE_JOB } from "../modules/categorization/job.js";
import { SYNC_NBU_RATES_JOB } from "../modules/currencies/exchange-rates.job.js";
import { createMailSetup } from "../modules/mail/config.js";
import { PROCESS_IMPORT_JOB } from "../modules/statement-import/imports.job.js";

import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { trustOneProxy } from "./config/trust-proxy.js";
import { createLogger } from "./logger.js";

try {
  process.loadEnvFile();
} catch {}

const config = loadConfig();
const logger = createLogger({ name: "api", level: config.logLevel });

const database = createDatabase(config.databaseUrl);

const redis = config.redisUrl
  ? createRedisClient(config.redisUrl, { connectionName: "api", logger })
  : undefined;

if (!redis) logger.warn("REDIS_URL is not set: auth rate limits are kept in process memory");

const importQueue = config.redisUrl
  ? createQueue(QUEUES.imports, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const ratesQueue = config.redisUrl
  ? createQueue(QUEUES.rates, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const monobank = createMonobankSetup(config.monobank);

if (!monobank) logger.warn("Monobank integration is off: disabled or no encryption key");

const monobankQueue = config.redisUrl
  ? createQueue(QUEUES.monobank, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const categorizationQueue = config.redisUrl
  ? createQueue(QUEUES.categorization, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const mail = createMailSetup(config.mail);

if (!mail) logger.warn("Mail is off: password reset letters cannot be sent");

const mailQueue =
  mail && config.redisUrl
    ? createQueue(QUEUES.mail, { connection: bullmqConnection(config.redisUrl) })
    : undefined;

const app = await buildApp(
  {
    db: database.db,
    auth: config.auth,
    docs: config.docs,
    redis,
    monobank,
    requestPasswordReset: mailQueue
      ? async (request) => {
          // Not kept once done: the data is an email address.
          await mailQueue.add(PASSWORD_RESET_MAIL_JOB, request, {
            removeOnComplete: true,
            removeOnFail: { age: 24 * 60 * 60 },
          });
        }
      : undefined,
    enqueueMonobankSync: monobankQueue
      ? async () => {
          await monobankQueue.add(MONOBANK_SYNC_JOB, {});
        }
      : undefined,
    enqueueCategorization: categorizationQueue
      ? async () => {
          await categorizationQueue.add(CATEGORIZE_JOB, {});
        }
      : undefined,
    enqueueRateBackfill: ratesQueue
      ? async (dates) => {
          await ratesQueue.add(SYNC_NBU_RATES_JOB, { dates });
        }
      : undefined,
    enqueueImport: importQueue
      ? async (importId) => {
          await importQueue.add(PROCESS_IMPORT_JOB, { importId }, { jobId: importId });
        }
      : undefined,
  },
  { loggerInstance: logger, trustProxy: config.trustProxy ? trustOneProxy : false },
);

app.addHook("onClose", async () => {
  await importQueue?.close();
  await ratesQueue?.close();
  await monobankQueue?.close();
  await categorizationQueue?.close();
  await mailQueue?.close();
  await database.close();

  if (redis) await closeRedis(redis);
});

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

let shuttingDown = false;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shuttingDown) process.exit(1);

    shuttingDown = true;
    app.log.info({ signal }, "Shutting down");

    app.close().then(
      () => process.exit(0),
      (err: unknown) => {
        app.log.error({ err }, "Error during shutdown");
        process.exit(1);
      },
    );
  });
}
