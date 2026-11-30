import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool, types, type CustomTypesConfig } from "pg";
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

export const NUMERIC_OID = 1700;

export const NUMERIC_ARRAY_OID = 1231;

const TEXT_ARRAY_OID = 1009;

type TypeParser = (value: string) => unknown;

// pg-types types the OID as an enum of scalar types; array OIDs are valid too.
const getTypeParser = types.getTypeParser as (
  oid: number,
  format?: "text" | "binary",
) => TypeParser;
const setTypeParser = types.setTypeParser as (oid: number, parse: TypeParser) => void;

const refuseBinaryNumeric: TypeParser = () => {
  throw new Error("Binary NUMERIC values are not supported; use text format");
};

/**
 * NUMERIC values (money, rates) must come back as decimal strings, never as
 * JavaScript numbers. The parsers are registered in pg's **global** type
 * registry because Drizzle's node-postgres driver passes its own per-query
 * `types` that override any pool-level parsers and fall back to that global
 * registry (for NUMERIC[] Drizzle returns the raw array text itself and its
 * numeric columns parse it into strings).
 *
 * - NUMERIC: the raw text. This is pg's default too; it is pinned here so it
 *   is explicit and tested.
 * - NUMERIC[] (plain pool queries only): an array of strings. pg's default
 *   parses it into floats.
 *
 * Runs once when this module is loaded. Nothing else in the code base may
 * call `types.setTypeParser` for these OIDs.
 */
export function registerNumericTypeParsers(): void {
  setTypeParser(NUMERIC_OID, (value) => value);
  setTypeParser(NUMERIC_ARRAY_OID, getTypeParser(TEXT_ARRAY_OID));
}

registerNumericTypeParsers();

/**
 * Pool-level guard: node-postgres never requests binary format by default;
 * if something enables it, binary NUMERIC fails instead of becoming a float.
 * Text format delegates to the global registry above.
 */
export const pgPoolTypes: CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: "text" | "binary") =>
    format === "binary" && (oid === NUMERIC_OID || oid === NUMERIC_ARRAY_OID)
      ? refuseBinaryNumeric
      : getTypeParser(oid, format)) as CustomTypesConfig["getTypeParser"],
};

export function createDatabase(databaseUrl: string): DatabaseConnection {
  const pool = new Pool({ connectionString: databaseUrl, types: pgPoolTypes });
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
