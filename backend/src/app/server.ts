import { createDatabase } from "../infrastructure/database/client.js";
import { closeRedis, createRedisClient } from "../infrastructure/redis/client.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { createLogger } from "./logger.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment.
}

const config = loadConfig();
const logger = createLogger({ name: "api" });

const database = createDatabase(config.databaseUrl);

const redis = config.redisUrl
  ? createRedisClient(config.redisUrl, { connectionName: "api", logger })
  : undefined;

if (!redis) logger.warn("REDIS_URL is not set: auth rate limits are kept in process memory");

const app = await buildApp(
  { db: database.db, auth: config.auth, redis },
  { loggerInstance: logger },
);

app.addHook("onClose", async () => {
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
