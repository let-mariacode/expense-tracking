import { createDatabase } from "../infrastructure/database/client.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config/env.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment.
}

const config = loadConfig();
const database = createDatabase(config.databaseUrl);

const app = await buildApp(
  { db: database.db, auth: config.auth },
  { logger: { redact: ["req.headers.authorization"] } },
);

app.addHook("onClose", () => database.close());

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}
