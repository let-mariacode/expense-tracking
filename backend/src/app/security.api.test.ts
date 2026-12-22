import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../infrastructure/database/client.js";
import { users } from "../infrastructure/database/schema/index.js";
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

describe("access tokens of an account", () => {
  it("stop working once the account is deleted", async () => {
    const app = await createTestApp(db);
    const user = await registerClient(app, "gone@example.test");

    expect((await user.get("/wallets")).statusCode).toBe(200);

    const deleted = await user.delete("/users/me", { current_password: PASSWORD });

    expect(deleted.statusCode).toBe(204);
    expect((await user.get("/wallets")).statusCode).toBe(401);
    expect((await user.get("/users/me")).statusCode).toBe(401);

    // Logging in again restores the account, but not the tokens issued before the deletion.
    expect((await login(app, "gone@example.test", PASSWORD, "203.0.113.1")).statusCode).toBe(200);
    expect((await user.get("/wallets")).statusCode).toBe(401);

    await app.close();
  });

  it("are refused when the account is marked deleted by any other path", async () => {
    const app = await createTestApp(db);
    const user = await registerClient(app, "marked@example.test");

    await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, user.userId));

    expect((await user.get("/wallets")).statusCode).toBe(401);

    await app.close();
  });

  it("stop working after signing out everywhere and after a password change", async () => {
    const app = await createTestApp(db);
    const first = await registerClient(app, "sessions@example.test");

    expect((await first.post("/auth/logout-all", {})).statusCode).toBe(204);
    expect((await first.get("/wallets")).statusCode).toBe(401);

    const second = (await login(app, "sessions@example.test", PASSWORD, "203.0.113.1")).json<{
      tokens: { access_token: string };
    }>();

    const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

    const changed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      headers: bearer(second.tokens.access_token),
      payload: { current_password: PASSWORD, new_password: "another long passphrase" },
    });

    expect(changed.statusCode).toBe(200);

    const read = (token: string) =>
      app.inject({ method: "GET", url: "/api/v1/wallets", headers: bearer(token) });

    expect((await read(second.tokens.access_token)).statusCode).toBe(401);

    expect(
      (await read(changed.json<{ tokens: { access_token: string } }>().tokens.access_token))
        .statusCode,
    ).toBe(200);

    await app.close();
  });
});

describe("AI suggestions consent", () => {
  it("are off for a new account until the user answers", async () => {
    const app = await createTestApp(db);
    const user = await registerClient(app, "consent@example.test");

    expect((await user.get("/users/me")).json()).toMatchObject({
      ai_suggestions: false,
      ai_suggestions_answered: false,
    });

    const answered = await user.patch("/users/me", { ai_suggestions: false });

    expect(answered.json()).toMatchObject({
      ai_suggestions: false,
      ai_suggestions_answered: true,
    });

    await app.close();
  });
});
