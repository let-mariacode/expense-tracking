// Background worker process. Run with `npm run worker` (built) or
// `npm run worker:dev` (watch mode). See docs/phase-0-foundations.md.
import { loadConfig } from "../app/config/env.js";
import { createLogger } from "../app/logger.js";
import { createDatabase } from "../infrastructure/database/client.js";
import { createWebhookAlertSink } from "../infrastructure/jobs/alerts.js";
import { bullmqConnection } from "../infrastructure/jobs/jobs.js";
import { createMonobankSetup } from "../modules/bank-integrations/monobank/config.js";
import { createClassifier } from "../modules/categorization/config.js";
import { startWorkerApp } from "./worker-app.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment.
}

const config = loadConfig();
const logger = createLogger({ name: "worker", level: config.logLevel });

if (!config.redisUrl) {
  logger.fatal("REDIS_URL is required to run the worker");
  process.exit(1);
}

const database = createDatabase(config.databaseUrl);

const app = await startWorkerApp(
  {
    db: database.db,
    logger,
    monobank: createMonobankSetup(config.monobank),
    classifier: createClassifier(config.llm),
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
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // A second signal while closing forces the exit.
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
