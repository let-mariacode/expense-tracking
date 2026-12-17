import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { users, wallets } from "../../infrastructure/database/schema/index.js";
import { createTestDatabase, truncateAll } from "../../test/test-app.js";

import { ACCOUNT_DELETION_GRACE_DAYS, accountPurgeJob } from "./account-deletion.job.js";

const NOW = new Date("2026-12-31T12:00:00Z");

const DAY_MS = 24 * 60 * 60 * 1000;

let db: Database;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(() => closeDb());

beforeEach(() => truncateAll(db));

async function addUser(email: string, deletedDaysAgo: number | null) {
  const [row] = await db
    .insert(users)
    .values({
      email,
      passwordHash: "x",
      deletedAt: deletedDaysAgo === null ? null : new Date(NOW.getTime() - deletedDaysAgo * DAY_MS),
    })
    .returning();

  await db.insert(wallets).values({ userId: row!.id, name: "W", type: "cash", currency: "UAH" });

  return row!.id;
}

const run = () =>
  accountPurgeJob({ db, now: () => NOW }).run(
    {},
    { logger: { info: () => undefined } as never, jobId: "1", attempt: 1 },
  );

describe("account purge job", () => {
  it("deletes accounts past the grace period with their data, and only those", async () => {
    const expired = await addUser("old@example.com", ACCOUNT_DELETION_GRACE_DAYS + 1);
    const waiting = await addUser("waiting@example.com", ACCOUNT_DELETION_GRACE_DAYS - 1);
    const active = await addUser("active@example.com", null);

    expect(await run()).toEqual({ deleted: 1 });

    const left = (await db.select({ id: users.id }).from(users)).map((row) => row.id);

    expect(left.toSorted()).toEqual([waiting, active].toSorted());
    expect(await db.select().from(wallets).where(eq(wallets.userId, expired))).toHaveLength(0);
  });

  it("is safe to run again", async () => {
    await addUser("old@example.com", ACCOUNT_DELETION_GRACE_DAYS + 5);

    await run();

    expect(await run()).toEqual({ deleted: 0 });
  });
});
