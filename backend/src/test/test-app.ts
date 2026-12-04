import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { FastifyInstance } from "fastify";
import { buildApp, type AppDependencies } from "../app/app.js";
import type { AuthConfig } from "../app/config/env.js";
import type { Database } from "../infrastructure/database/client.js";
import { MIGRATIONS_FOLDER } from "../infrastructure/database/migrations-folder.js";
import * as schema from "../infrastructure/database/schema/index.js";
import type { RedisClient } from "../infrastructure/redis/client.js";

export const testAuthConfig: AuthConfig = {
  jwtAccessSecret: "test-secret-that-is-at-least-32-characters-long",
  accessTokenTtlSeconds: 900,
  refreshTokenTtlDays: 30,
  refreshCookieSecure: true,
  rateLimit: false,
};

/**
 * In-process PostgreSQL (PGlite) with the committed migrations applied.
 * It runs the real Postgres engine, so constraints and SQL behave as in
 * production, without needing Docker.
 */
export async function createTestDatabase(): Promise<{ db: Database; close(): Promise<void> }> {
  const client = new PGlite();
  const db = drizzle(client, { schema });

  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });

  return { db: db as unknown as Database, close: () => client.close() };
}

export async function truncateAll(db: Database): Promise<void> {
  // Not TRUNCATE ... CASCADE: that would also empty the seeded system categories.
  // Deleting users cascades to every row a user owns.
  await db.execute(sql`DELETE FROM users`);
}

export async function createTestApp(
  db: Database,
  auth: Partial<AuthConfig> = {},
  extra: {
    redis?: RedisClient;
    rateProviders?: AppDependencies["rateProviders"];
    now?: () => Date;
    enqueueImport?: AppDependencies["enqueueImport"];
  } = {},
): Promise<FastifyInstance> {
  const app = await buildApp({
    db,
    auth: { ...testAuthConfig, ...auth },
    redis: extra.redis,
    rateProviders: extra.rateProviders,
    now: extra.now,
    enqueueImport: extra.enqueueImport,
  });

  await app.ready();

  return app;
}
