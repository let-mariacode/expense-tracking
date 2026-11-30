import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import { refreshTokens, users } from "../../infrastructure/database/schema/index.js";
import { createTestDatabase, truncateAll } from "../../test/test-app.js";
import {
  REFRESH_TOKEN_CLEANUP_JOB,
  REFRESH_TOKEN_RETENTION_DAYS,
  refreshTokenCleanupJob,
  refreshTokenCleanupSchedule,
} from "./refresh-token-cleanup.job.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const NOW = new Date("2026-11-30T03:15:00.000Z");

const daysFromNow = (days: number) => new Date(NOW.getTime() + days * DAY_MS);

let db: Database;
let closeDb: () => Promise<void>;
let userId: string;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(() => closeDb());

beforeEach(async () => {
  await truncateAll(db);

  const [user] = await db
    .insert(users)
    .values({ email: "cleanup@example.com", passwordHash: "x" })
    .returning({ id: users.id });

  userId = user?.id ?? "";
});

async function insertToken(
  label: string,
  familyId: string,
  expiresInDays: number,
  revokedDaysAgo?: number,
) {
  await db.insert(refreshTokens).values({
    userId,
    familyId,
    tokenHash: label.padEnd(64, "0"),
    expiresAt: daysFromNow(expiresInDays),
    revokedAt: revokedDaysAgo === undefined ? null : daysFromNow(-revokedDaysAgo),
  });
}

async function remainingLabels(): Promise<string[]> {
  const rows = await db.select({ hash: refreshTokens.tokenHash }).from(refreshTokens);

  return rows.map((row) => row.hash.replace(/0+$/, "")).toSorted();
}

function runCleanup() {
  const logger = {
    info: vi.fn<(fields: object, message?: string) => void>(),
    child: vi.fn<() => unknown>(),
  };

  return refreshTokenCleanupJob({ db, now: () => NOW }).run(
    {},
    {
      logger: logger as unknown as Logger,
      jobId: "1",
      attempt: 1,
    },
  );
}

describe("refresh-token cleanup job", () => {
  it("is scheduled daily on the maintenance queue", () => {
    expect(refreshTokenCleanupSchedule).toMatchObject({
      queue: "maintenance",
      jobName: REFRESH_TOKEN_CLEANUP_JOB,
      repeat: { pattern: "15 3 * * *", tz: "UTC" },
    });
    expect(REFRESH_TOKEN_RETENTION_DAYS).toBe(7);
  });

  it("deletes only tokens that can no longer matter", async () => {
    // Live family: the current token plus an older rotated (revoked) one.
    // The revoked one must stay for reuse detection.
    const live = randomUUID();
    await insertToken("a1", live, 20);
    await insertToken("a2", live, 19, 10);

    // Logged out 10 days ago: whole family revoked, past retention.
    const loggedOutLongAgo = randomUUID();
    await insertToken("b1", loggedOutLongAgo, 15, 10);
    await insertToken("b2", loggedOutLongAgo, 14, 12);

    // Logged out 2 days ago: dead, but still inside retention.
    const loggedOutRecently = randomUUID();
    await insertToken("c1", loggedOutRecently, 25, 2);

    // Expired 8 days ago, never revoked: past retention.
    await insertToken("d1", randomUUID(), -8);

    // Expired 3 days ago: inside retention.
    await insertToken("e1", randomUUID(), -3);

    // Expired 9 days ago but in a family that still has a live token.
    const mixed = randomUUID();
    await insertToken("f1", mixed, -9, 30);
    await insertToken("f2", mixed, 5);

    expect(await runCleanup()).toEqual({ deleted: 4 });
    expect(await remainingLabels()).toEqual(["a1", "a2", "c1", "e1", "f2"]);
  });

  it("is idempotent", async () => {
    await insertToken("d1", randomUUID(), -8);

    expect(await runCleanup()).toEqual({ deleted: 1 });
    expect(await runCleanup()).toEqual({ deleted: 0 });
  });

  it("rejects unexpected job data permanently", async () => {
    const logger = {
      info: vi.fn<(fields: object, message?: string) => void>(),
      child: vi.fn<() => unknown>(),
    } as unknown as Logger;

    await expect(
      refreshTokenCleanupJob({ db }).run({ userId: "x" }, { logger, jobId: "1", attempt: 1 }),
    ).rejects.toThrow(/Invalid job data/);
  });
});
