import { loadConfig } from "../app/config/env.js";
import { createLogger } from "../app/logger.js";
import { createDatabase } from "../infrastructure/database/client.js";
import { createWebhookAlertSink } from "../infrastructure/jobs/alerts.js";
import { bullmqConnection } from "../infrastructure/jobs/jobs.js";
import { closeRedis, createRedisClient } from "../infrastructure/redis/client.js";
import { createMonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import { createClassifier } from "../modules/categorization/config.js";
import { createMailSetup } from "../modules/mail/config.js";
import { createLimitedMailer, redisSendCounter } from "../modules/mail/limits.js";

import { startWorkerApp } from "./worker-app.js";

try {
  process.loadEnvFile();
} catch {}

const config = loadConfig();
const logger = createLogger({ name: "worker", level: config.logLevel });

if (!config.redisUrl) {
  logger.fatal("REDIS_URL is required to run the worker");
  process.exit(1);
}

const database = createDatabase(config.databaseUrl);

const redis = createRedisClient(config.redisUrl, { connectionName: "worker", logger });

const mail = createMailSetup(config.mail);

const app = await startWorkerApp(
  {
    db: database.db,
    logger,
    monobank: createMonobankSetup(config.monobank),
    classifier: createClassifier(config.llm),
    mail: mail && {
      mailer: createLimitedMailer(mail.mailer, redisSendCounter(redis), logger),
    },
    codeKey: config.auth.jwtAccessSecret,
    alert: config.alertWebhookUrl
      ? createWebhookAlertSink(config.alertWebhookUrl, logger)
      : undefined,
  },
  { connection: bullmqConnection(config.redisUrl) },
);

logger.info({ queues: [...app.queues.keys()] }, "Worker started");

let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "Shutting down worker");

  await app.close();
  await database.close();
  await closeRedis(redis);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (shuttingDown) process.exit(1);

    shuttingDown = true;

    shutdown(signal).then(
      () => process.exit(0),
      (err: unknown) => {
        logger.error({ err }, "Error during worker shutdown");
        process.exit(1);
      },
    );
  });
}
