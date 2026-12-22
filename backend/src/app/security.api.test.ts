import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../infrastructure/database/client.js";
import { registerClient } from "../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../test/test-app.js";

import { trustOneProxy } from "./config/trust-proxy.js";

const PASSWORD = "correct horse battery";

const LIMIT = { max: 10, windowSeconds: 60 };

let db: Database;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(async () => {
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);
});

const login = (
  app: Awaited<ReturnType<typeof createTestApp>>,
  email: string,
  password: string,
  forwardedFor: string,
) =>
  app.inject({
    method: "POST",
    url: "/api/v1/auth/login",
    payload: { email, password },
    headers: { "x-forwarded-for": forwardedFor },
  });

describe("login rate limits", () => {
  it("answers 429 to 20 attempts that each claim another address", async () => {
    const app = await createTestApp(db, { rateLimit: LIMIT }, { trustProxy: trustOneProxy });

    const statuses: number[] = [];

    for (let attempt = 0; attempt < 20; attempt++) {
      const response = await login(
        app,
        "victim@example.test",
        "wrong-password",
        `203.0.113.${attempt}`,
      );

      statuses.push(response.statusCode);
    }

    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(statuses.slice(10)).toEqual(Array(10).fill(429));

    await app.close();
  });

  it("reads only the address the proxy added, not the ones the client sent before it", async () => {
    const app = await createTestApp(db, { rateLimit: LIMIT }, { trustProxy: trustOneProxy });

    const statuses: number[] = [];

    for (let attempt = 0; attempt < 12; attempt++) {
      const response = await login(
        app,
        `person-${attempt}@example.test`,
        "wrong-password",
        `203.0.113.${attempt}, 198.51.100.7`,
      );

      statuses.push(response.statusCode);
    }

    expect(statuses.at(-1)).toBe(429);

    await app.close();
  });

  it("does not count successful logins against the account", async () => {
    const app = await createTestApp(db, { rateLimit: LIMIT }, { trustProxy: trustOneProxy });

    await registerClient(app, "busy@example.test");

    for (let attempt = 0; attempt < 15; attempt++) {
      const response = await login(app, "busy@example.test", PASSWORD, `203.0.113.${attempt}`);

      expect(response.statusCode).toBe(200);
    }

    await app.close();
  });
});
