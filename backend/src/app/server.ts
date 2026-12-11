import { createDatabase } from "../infrastructure/database/client.js";
import { closeRedis, createRedisClient } from "../infrastructure/redis/client.js";
import { bullmqConnection, QUEUES } from "../infrastructure/jobs/jobs.js";
import { createQueue } from "../infrastructure/jobs/runtime.js";
import { CATEGORIZE_JOB } from "../modules/categorization/job.js";
import { PROCESS_IMPORT_JOB } from "../modules/statement-import/imports.job.js";
import { createMonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import { MONOBANK_SYNC_JOB } from "../modules/bank-integrations/monobank/jobs.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createLogger } from "./logger.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment.
}

const config = loadConfig();
const logger = createLogger({ name: "api", level: config.logLevel });

const database = createDatabase(config.databaseUrl);

const redis = config.redisUrl
  ? createRedisClient(config.redisUrl, { connectionName: "api", logger })
  : undefined;

if (!redis) logger.warn("REDIS_URL is not set: auth rate limits are kept in process memory");

// The API only queues uploaded statements; the worker process parses them.
const importQueue = config.redisUrl
  ? createQueue(QUEUES.imports, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const monobank = createMonobankSetup(config.monobank);

if (!monobank) logger.warn("Monobank integration is off: disabled or no encryption key");

const monobankQueue = config.redisUrl
  ? createQueue(QUEUES.monobank, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const categorizationQueue = config.redisUrl
  ? createQueue(QUEUES.categorization, { connection: bullmqConnection(config.redisUrl) })
  : undefined;

const app = await buildApp(
  {
    db: database.db,
    auth: config.auth,
    docs: config.docs,
    redis,
    monobank,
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
    enqueueImport: importQueue
      ? async (importId) => {
          // The import id as job id: the same import is never queued twice.
          await importQueue.add(PROCESS_IMPORT_JOB, { importId }, { jobId: importId });
        }
      : undefined,
  },
  { loggerInstance: logger, trustProxy: config.trustProxy },
);

app.addHook("onClose", async () => {
  await importQueue?.close();
  await monobankQueue?.close();
  await categorizationQueue?.close();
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
    // A second signal while closing forces the exit.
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
