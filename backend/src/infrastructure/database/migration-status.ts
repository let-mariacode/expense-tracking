import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { MIGRATIONS_FOLDER } from "./migrations-folder.js";

export type MigrationStatus = "ok" | "pending" | "unknown";

/**
 * Timestamp of the newest committed migration, from drizzle-kit's journal.
 * Undefined when the journal is not shipped next to the code (the `tsc`
 * build does not copy the migrations folder into dist/).
 */
export function latestCommittedMigrationMillis(
  folder: string = MIGRATIONS_FOLDER,
): number | undefined {
  try {
    const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
      entries?: { when?: unknown }[];
    };

    const times = (journal.entries ?? [])
      .map((entry) => entry.when)
      .filter((when): when is number => typeof when === "number");

    return times.length > 0 ? Math.max(...times) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Compares the newest applied migration with the newest committed one, the
 * same rule drizzle's migrator uses to decide what to apply. "pending" when
 * the database is behind (or was never migrated), "unknown" when the journal
 * is not available. Throws only if the database itself cannot be queried.
 */
export async function getMigrationStatus(
  db: Database,
  latestCommitted: number | undefined,
): Promise<MigrationStatus> {
  if (latestCommitted === undefined) return "unknown";

  const exists = (await db.execute(
    sql`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS present`,
  )) as unknown as { rows: { present: boolean }[] };

  if (exists.rows[0]?.present !== true) return "pending";

  const latest = (await db.execute(
    sql`SELECT max(created_at)::text AS applied FROM drizzle.__drizzle_migrations`,
  )) as unknown as { rows: { applied: string | null }[] };

  const applied = latest.rows[0]?.applied;

  return applied !== null && applied !== undefined && Number(applied) >= latestCommitted
    ? "ok"
    : "pending";
}
