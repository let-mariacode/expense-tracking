import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema/index.js";

/**
 * Driver-agnostic database handle. Both the root connection and a
 * transaction object satisfy it, so repositories accept either and callers
 * pass the transaction explicitly for atomic operations.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseConnection {
  db: Database;
  close(): Promise<void>;
}

export function createDatabase(databaseUrl: string): DatabaseConnection {
  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle(pool, { schema });

  return { db, close: () => pool.end() };
}

/** PostgreSQL unique_violation, unwrapping drizzle's query error wrapper. */
export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const candidate = e as { code?: unknown; constraint?: unknown };

    if (candidate.code === "23505") {
      return constraint === undefined || candidate.constraint === constraint;
    }
  }

  return false;
}
