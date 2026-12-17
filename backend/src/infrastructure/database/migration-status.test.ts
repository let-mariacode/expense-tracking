import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../app/app.js";
import { createTestDatabase, testAuthConfig } from "../../test/test-app.js";

import type { Database } from "./client.js";
import { getMigrationStatus, latestCommittedMigrationMillis } from "./migration-status.js";
import * as schema from "./schema/index.js";

describe("latestCommittedMigrationMillis", () => {
  it("reads the newest entry of the committed journal", () => {
    expect(latestCommittedMigrationMillis()).toBeGreaterThan(0);
  });

  it("is undefined when the journal is missing or malformed", () => {
    const folder = mkdtempSync(join(tmpdir(), "migrations-"));

    expect(latestCommittedMigrationMillis(folder)).toBeUndefined();

    mkdirSync(join(folder, "meta"));
    writeFileSync(join(folder, "meta", "_journal.json"), "not json");

    expect(latestCommittedMigrationMillis(folder)).toBeUndefined();
  });
});

describe("getMigrationStatus", () => {
  let migrated: { db: Database; close(): Promise<void> };
  let empty: PGlite;
  let emptyDb: Database;

  beforeAll(async () => {
    migrated = await createTestDatabase();
    empty = new PGlite();
    emptyDb = drizzle(empty, { schema }) as unknown as Database;
  });

  afterAll(async () => {
    await migrated.close();
    await empty.close();
  });

  it("is ok when every committed migration is applied", async () => {
    expect(await getMigrationStatus(migrated.db, latestCommittedMigrationMillis())).toBe("ok");
  });

  it("is pending when a newer migration is committed than applied", async () => {
    const newer = (latestCommittedMigrationMillis() ?? 0) + 1;

    expect(await getMigrationStatus(migrated.db, newer)).toBe("pending");
  });

  it("is pending for a database that was never migrated", async () => {
    expect(await getMigrationStatus(emptyDb, latestCommittedMigrationMillis())).toBe("pending");
  });

  it("is unknown without a journal", async () => {
    expect(await getMigrationStatus(migrated.db, undefined)).toBe("unknown");
  });

  it("makes /health/ready fail on an unmigrated database", async () => {
    const app = await buildApp({ db: emptyDb, auth: testAuthConfig });

    const res = await app.inject({ method: "GET", url: "/health/ready" });

    expect(res.statusCode).toBe(503);

    expect(res.json()).toEqual({
      status: "unavailable",
      checks: { database: "ok", migrations: "pending", redis: "not_configured" },
    });

    await app.close();
  });
});
