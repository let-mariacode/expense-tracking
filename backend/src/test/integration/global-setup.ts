import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, escapeIdentifier } from "pg";
import { MIGRATIONS_FOLDER } from "../../infrastructure/database/migrations-folder.js";
import { TEST_DATABASE_URL, testDatabaseName } from "./env.js";

const HINT =
  "Integration tests need the docker-compose PostgreSQL and Redis. Start them with " +
  "`docker compose up -d` in the repository root (see docs/phase-0-foundations.md).";

async function connect(url: string): Promise<Client> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 3_000 });

  try {
    await client.connect();
  } catch (err) {
    throw new Error(`Cannot connect to PostgreSQL. ${HINT}`, { cause: err });
  }

  return client;
}

/**
 * Creates the test database if it does not exist, then rebuilds its schema
 * from the committed migrations, so every run starts from the same state.
 */
export default async function setup(): Promise<void> {
  const name = testDatabaseName();

  const adminUrl = new URL(TEST_DATABASE_URL);
  adminUrl.pathname = "/postgres";

  const admin = await connect(adminUrl.toString());

  try {
    const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);

    if (existing.rowCount === 0) await admin.query(`CREATE DATABASE ${escapeIdentifier(name)}`);
  } finally {
    await admin.end();
  }

  const client = await connect(TEST_DATABASE_URL);

  try {
    await client.query("DROP SCHEMA IF EXISTS drizzle CASCADE");
    await client.query("DROP SCHEMA public CASCADE");
    await client.query("CREATE SCHEMA public");

    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await client.end();
  }
}
