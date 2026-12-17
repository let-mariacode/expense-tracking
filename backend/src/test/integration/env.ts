try {
  process.loadEnvFile();
} catch {}

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://expense:change_me_local_only@127.0.0.1:5432/expense_tracking_test";

export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6379/15";

export function testDatabaseName(url: string = TEST_DATABASE_URL): string {
  const name = decodeURIComponent(new URL(url).pathname.slice(1));

  if (!/^[a-z0-9_]+_test$/.test(name)) {
    throw new Error(
      "TEST_DATABASE_URL must name a database ending in _test; its schema is dropped on every run",
    );
  }

  return name;
}
