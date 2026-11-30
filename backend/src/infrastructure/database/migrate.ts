// Applies committed SQL migrations. Run with `npm run db:migrate`.
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { loadConfig } from "../../app/config/env.js";
import { createDatabase } from "./client.js";
import { MIGRATIONS_FOLDER } from "./migrations-folder.js";

try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment.
}

const config = loadConfig();
const { db, close } = createDatabase(config.databaseUrl);

try {
  await migrate(db as Parameters<typeof migrate>[0], { migrationsFolder: MIGRATIONS_FOLDER });
  // CLI script: stdout is the intended output channel.
  // oxlint-disable-next-line no-console
  console.log("Migrations applied.");
} finally {
  await close();
}
