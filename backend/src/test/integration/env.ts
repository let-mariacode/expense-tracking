/**
 * Connection settings for `npm run test:integration`, shared by the global
 * setup and the test files. Defaults match the root docker-compose.yml.
 *
 * - TEST_DATABASE_URL: a database whose name ends in `_test`. The global setup
 *   creates it if missing and rebuilds its schema on every run, so it must
 *   never point at real data.
 * - TEST_REDIS_URL: defaults to Redis database 15. Tests write only under
 *   their own key prefixes and delete only those keys.
 */
try {
  process.loadEnvFile();
} catch {
  // No .env file; rely on the process environment and the defaults.
}

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://expense:change_me_local_only@127.0.0.1:5432/expense_tracking_test";

export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6379/15";

/** Refuses to run against a database that is not clearly a test database. */
export function testDatabaseName(url: string = TEST_DATABASE_URL): string {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));

  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(
      "TEST_DATABASE_URL must name a database ending in _test; its schema is dropped on every run",
    );
  }

  return name;
}
