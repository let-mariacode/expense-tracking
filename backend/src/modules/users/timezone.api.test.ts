import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let client: TestClient;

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

  client = await registerClient(app, "tz@example.com");
});

describe("user time zone", () => {
  it("is Europe/Kyiv until changed", async () => {
    expect((await client.get("/users/me")).json()).toMatchObject({ timezone: "Europe/Kyiv" });
  });

  it.each(["UTC", "Europe/Kyiv", "America/New_York", "Asia/Kolkata", "Etc/GMT+3"])(
    "accepts %s",
    async (zone) => {
      const res = await client.patch("/users/me", { timezone: zone });

      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ timezone: zone });

      expect((await client.get("/users/me")).json()).toMatchObject({ timezone: zone });
    },
  );

  it("can be changed together with the base currency", async () => {
    const res = await client.patch("/users/me", {
      timezone: "Europe/Warsaw",
      base_currency: "PLN",
    });

    expect(res.json()).toMatchObject({ timezone: "Europe/Warsaw", base_currency: "PLN" });
  });

  it("is left alone by a change of something else", async () => {
    await client.patch("/users/me", { timezone: "Europe/Warsaw" });

    expect((await client.patch("/users/me", { base_currency: "EUR" })).json()).toMatchObject({
      timezone: "Europe/Warsaw",
    });
  });

  it.each(["", "Mars/Base", "+03:00", "Kyiv", "Europe/Kyiv; DROP TABLE users", "europe/kyiv ", 5])(
    "rejects %j",
    async (zone) => {
      const res = await client.patch("/users/me", { timezone: zone });

      expect(res.statusCode).toBe(400);

      expect((await client.get("/users/me")).json()).toMatchObject({ timezone: "Europe/Kyiv" });
    },
  );
});
