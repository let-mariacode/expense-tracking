import { migrate } from "drizzle-orm/node-postgres/migrator";

import { loadConfig } from "../../app/config/env.js";

import { createDatabase } from "./client.js";
import { MIGRATIONS_FOLDER } from "./migrations-folder.js";

try {
  process.loadEnvFile();
} catch {}

const config = loadConfig();
const { db, close } = createDatabase(config.databaseUrl);

try {
  await migrate(db as Parameters<typeof migrate>[0], { migrationsFolder: MIGRATIONS_FOLDER });
  // oxlint-disable-next-line no-console
  console.log("Migrations applied.");
} finally {
  await close();
}
