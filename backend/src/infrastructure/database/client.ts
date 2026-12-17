import { drizzle } from "drizzle-orm/node-postgres";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { Pool, types, type CustomTypesConfig } from "pg";

import * as schema from "./schema/index.js";

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DatabaseConnection {
  db: Database;
  close(): Promise<void>;
}

export const NUMERIC_OID = 1700;

export const NUMERIC_ARRAY_OID = 1231;

const TEXT_ARRAY_OID = 1009;

type TypeParser = (value: string) => unknown;

const getTypeParser = types.getTypeParser as (
  oid: number,
  format?: "text" | "binary",
) => TypeParser;

const setTypeParser = types.setTypeParser as (oid: number, parse: TypeParser) => void;

const refuseBinaryNumeric: TypeParser = () => {
  throw new Error("Binary NUMERIC values are not supported; use text format");
};

export function registerNumericTypeParsers(): void {
  setTypeParser(NUMERIC_OID, (value) => value);
  setTypeParser(NUMERIC_ARRAY_OID, getTypeParser(TEXT_ARRAY_OID));
}

registerNumericTypeParsers();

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

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  for (let e: unknown = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    const candidate = e as { code?: unknown; constraint?: unknown };

    if (candidate.code === "23505") {
      return constraint === undefined || candidate.constraint === constraint;
    }
  }

  return false;
}
