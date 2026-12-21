import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

import { createNotificationsRepository } from "./notifications.repository.js";

interface Listed {
  id: string;
  kind: string;
  params: Record<string, string | number>;
  read: boolean;
}

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());

  app = await createTestApp(db);
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);

  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");
});

const list = async (client: TestClient) => {
  const res = await client.get("/notifications");

  expect(res.statusCode).toBe(200);

  return res.json<{ notifications: Listed[] }>().notifications;
};

describe("notifications", () => {
  it("requires authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/notifications" });

    expect(res.statusCode).toBe(401);
  });

  it("shows and marks only the user's own", async () => {
    const repo = createNotificationsRepository(db);

    await repo.addOnce(alice.userId, "import_failed", { filename: "a.csv" }, "import:1");
    await repo.addOnce(alice.userId, "import_failed", { filename: "a.csv" }, "import:1");

    const [mine, ...rest] = await list(alice);

    expect(rest).toHaveLength(0);
    expect(mine).toMatchObject({ params: { filename: "a.csv" }, read: false });
    expect(await list(bob)).toHaveLength(0);

    expect((await bob.post(`/notifications/${mine?.id}/read`, {})).statusCode).toBe(404);

    await bob.post("/notifications/read-all", {});

    expect((await list(alice))[0]?.read).toBe(false);

    expect((await alice.post(`/notifications/${mine?.id}/read`, {})).statusCode).toBe(204);
    expect((await list(alice))[0]?.read).toBe(true);
  });

  it("adds up repeated syncs until the user has read them", async () => {
    const repo = createNotificationsRepository(db);

    const add = (count: number) =>
      repo.addOrMerge(alice.userId, "sync_done", (previous) => ({
        imported: Number(previous?.imported ?? 0) + count,
      }));

    await add(2);
    await add(3);

    expect((await list(alice)).map((item) => item.params)).toEqual([{ imported: 5 }]);

    await alice.post("/notifications/read-all", {});
    await add(1);

    expect((await list(alice)).map((item) => item.params)).toEqual([
      { imported: 1 },
      { imported: 5 },
    ]);
  });

  it("reports new rates once a day, only to those with foreign currency", async () => {
    const repo = createNotificationsRepository(db);

    await alice.post("/wallets", { name: "Cash", type: "cash", currency: "USD" });
    await bob.post("/wallets", { name: "Cash", type: "cash", currency: "UAH" });

    await repo.addRatesUpdated("2026-12-01");
    await repo.addRatesUpdated("2026-12-02");
    await repo.addRatesUpdated("2026-12-02");

    expect((await list(alice)).map((item) => item.params)).toEqual([{ date: "2026-12-02" }]);
    expect(await list(bob)).toHaveLength(0);
  });
});
