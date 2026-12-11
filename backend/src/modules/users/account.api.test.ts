import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import { users, wallets } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

const PASSWORD = "correct horse battery";
const NEW_PASSWORD = "another horse staple";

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

const login = (email: string, password: string) =>
  app.inject({ method: "POST", url: "/api/v1/auth/login", payload: { email, password } });

const refreshCookieOf = (res: Awaited<ReturnType<typeof login>>) =>
  res.cookies.find((cookie) => cookie.name === "refresh_token");

const refresh = (token: string) =>
  app.inject({ method: "POST", url: "/api/v1/auth/refresh", cookies: { refresh_token: token } });

async function seedData(client: TestClient) {
  const wallet = (
    await client.post("/wallets", { name: "Card", type: "bank_card", currency: "UAH" })
  ).json<{ id: string }>();

  const created = await client.post("/transactions/quick", {
    wallet_id: wallet.id,
    amount: "-12.50",
    description: "Coffee",
    occurred_at: "2026-12-01T10:00:00Z",
  });

  expect(created.statusCode).toBe(201);

  return wallet.id;
}

describe("display name", () => {
  it("is empty until set, then saved, trimmed and clearable", async () => {
    expect((await alice.get("/users/me")).json()).toMatchObject({ name: null });

    const set = await alice.patch("/users/me", { name: "  Alice A.  " });

    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ name: "Alice A." });

    const cleared = await alice.patch("/users/me", { name: null });

    expect(cleared.json()).toMatchObject({ name: null });
  });

  it.each(["", "   ", "x".repeat(101), "a\u0000b"])("rejects %j", async (name) => {
    expect((await alice.patch("/users/me", { name })).statusCode).toBe(400);
  });
});

describe("change e-mail", () => {
  it("needs the current password", async () => {
    const res = await alice.post("/users/me/email", {
      email: "new@example.com",
      current_password: "wrong password",
    });

    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: "invalid_password" } });
    expect((await alice.get("/users/me")).json()).toMatchObject({ email: "alice@example.com" });
  });

  it("changes the login e-mail, normalised, and keeps the session", async () => {
    const res = await alice.post("/users/me/email", {
      email: "  New@Example.COM ",
      current_password: PASSWORD,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ email: "new@example.com" });

    expect((await login("new@example.com", PASSWORD)).statusCode).toBe(200);
    expect((await login("alice@example.com", PASSWORD)).statusCode).toBe(401);
    expect((await alice.get("/users/me")).statusCode).toBe(200);
  });

  it("refuses an address another account uses", async () => {
    const res = await alice.post("/users/me/email", {
      email: "bob@example.com",
      current_password: PASSWORD,
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "email_taken" } });
  });

  it("accepts the current address as a no-op and rejects a malformed one", async () => {
    const same = await alice.post("/users/me/email", {
      email: "alice@example.com",
      current_password: PASSWORD,
    });

    expect(same.statusCode).toBe(200);

    const bad = await alice.post("/users/me/email", {
      email: "not-an-email",
      current_password: PASSWORD,
    });

    expect(bad.statusCode).toBe(400);
  });
});

describe("change password", () => {
  it("needs the current password and leaves sessions alone when it is wrong", async () => {
    const first = await login("alice@example.com", PASSWORD);
    const token = refreshCookieOf(first)?.value ?? "";

    const res = await alice.post("/auth/change-password", {
      current_password: "wrong password",
      new_password: NEW_PASSWORD,
    });

    expect(res.statusCode).toBe(403);
    expect((await refresh(token)).statusCode).toBe(200);
  });

  it("rejects a short new password", async () => {
    const res = await alice.post("/auth/change-password", {
      current_password: PASSWORD,
      new_password: "short",
    });

    expect(res.statusCode).toBe(400);
  });

  it("ends every other session, keeps this device signed in and switches the password", async () => {
    const other = await login("alice@example.com", PASSWORD);
    const otherToken = refreshCookieOf(other)?.value ?? "";

    const res = await alice.post("/auth/change-password", {
      current_password: PASSWORD,
      new_password: NEW_PASSWORD,
    });

    expect(res.statusCode).toBe(200);

    const cookie = refreshCookieOf(res);

    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Strict", path: "/api/v1/auth" });
    expect(res.json<{ tokens: { access_token: string } }>().tokens.access_token).toBeTruthy();
    expect(res.body).not.toContain(cookie?.value ?? "missing");

    // The other device is signed out; the one that changed the password is not.
    expect((await refresh(otherToken)).statusCode).toBe(401);
    expect((await refresh(cookie?.value ?? "")).statusCode).toBe(200);

    expect((await login("alice@example.com", PASSWORD)).statusCode).toBe(401);
    expect((await login("alice@example.com", NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("does not touch another user's sessions", async () => {
    const bobSession = await login("bob@example.com", PASSWORD);

    await alice.post("/auth/change-password", {
      current_password: PASSWORD,
      new_password: NEW_PASSWORD,
    });

    expect((await refresh(refreshCookieOf(bobSession)?.value ?? "")).statusCode).toBe(200);
  });

  it("requires authentication", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/change-password",
      payload: { current_password: PASSWORD, new_password: NEW_PASSWORD },
    });

    expect(res.statusCode).toBe(401);
  });
});

describe("sign out everywhere", () => {
  it("revokes every refresh token of the user only", async () => {
    const one = refreshCookieOf(await login("alice@example.com", PASSWORD))?.value ?? "";
    const two = refreshCookieOf(await login("alice@example.com", PASSWORD))?.value ?? "";
    const bobToken = refreshCookieOf(await login("bob@example.com", PASSWORD))?.value ?? "";

    const res = await alice.post("/auth/logout-all", {});

    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((cookie) => cookie.name === "refresh_token")?.value).toBe("");

    expect((await refresh(one)).statusCode).toBe(401);
    expect((await refresh(two)).statusCode).toBe(401);
    expect((await refresh(bobToken)).statusCode).toBe(200);
  });
});

describe("data export", () => {
  it("returns the user's data as a JSON download without secrets", async () => {
    const walletId = await seedData(alice);

    const res = await alice.get("/users/me/export");

    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["content-disposition"]).toMatch(
      /^attachment; filename="expense-tracking-export-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(res.headers["cache-control"]).toBe("no-store");

    const body = res.json<{
      format_version: number;
      user: Record<string, unknown>;
      wallets: { id: string }[];
      transactions: { settlement_amount: string; description: string }[];
    }>();

    expect(body.format_version).toBe(1);
    expect(body.user).toMatchObject({ email: "alice@example.com", base_currency: "UAH" });
    expect(body.wallets.map((wallet) => wallet.id)).toEqual([walletId]);
    expect(body.transactions).toHaveLength(1);
    expect(body.transactions[0]).toMatchObject({ settlement_amount: "-12.50" });

    // Secrets stay out, in every spelling.
    expect(res.body).not.toMatch(/password|token_hash|argon2/i);
    expect(Object.keys(body.user)).not.toContain("password_hash");
  });

  it("contains nothing of another user", async () => {
    await seedData(alice);
    await seedData(bob);

    const body = (await bob.get("/users/me/export")).json<{
      user: { email: string };
      wallets: unknown[];
      transactions: unknown[];
    }>();

    expect(body.user.email).toBe("bob@example.com");
    expect(body.wallets).toHaveLength(1);
    expect(body.transactions).toHaveLength(1);
  });

  it("requires authentication", async () => {
    expect((await app.inject({ method: "GET", url: "/api/v1/users/me/export" })).statusCode).toBe(
      401,
    );
  });
});

describe("account deletion", () => {
  it("needs the current password and deletes nothing without it", async () => {
    await seedData(alice);

    const res = await alice.delete("/users/me", { current_password: "wrong password" });

    expect(res.statusCode).toBe(403);
    expect(await db.select().from(users).where(eq(users.email, "alice@example.com"))).toHaveLength(
      1,
    );
  });

  it("ends every session and stops the account, but keeps the data during the grace period", async () => {
    await seedData(alice);
    await seedData(bob);

    const other = refreshCookieOf(await login("alice@example.com", PASSWORD))?.value ?? "";

    const res = await alice.delete("/users/me", { current_password: PASSWORD });

    expect(res.statusCode).toBe(204);
    expect(res.cookies.find((cookie) => cookie.name === "refresh_token")?.value).toBe("");

    const [row] = await db.select().from(users).where(eq(users.id, alice.userId));

    expect(row?.deletedAt).toBeInstanceOf(Date);
    expect(await db.select().from(wallets).where(eq(wallets.userId, alice.userId))).toHaveLength(1);

    // Already issued access tokens stop working for the profile, refresh tokens are dead.
    expect((await alice.get("/users/me")).statusCode).toBe(401);
    expect((await refresh(other)).statusCode).toBe(401);

    expect(await db.select().from(wallets).where(eq(wallets.userId, bob.userId))).toHaveLength(1);
  });

  it("is cancelled by signing in again with the right password", async () => {
    await alice.delete("/users/me", { current_password: PASSWORD });

    expect((await login("alice@example.com", "wrong password")).statusCode).toBe(401);

    const [still] = await db.select().from(users).where(eq(users.id, alice.userId));

    expect(still?.deletedAt).toBeInstanceOf(Date);

    expect((await login("alice@example.com", PASSWORD)).statusCode).toBe(200);

    const [restored] = await db.select().from(users).where(eq(users.id, alice.userId));

    expect(restored?.deletedAt).toBeNull();
  });

  it("keeps the address reserved while the account waits", async () => {
    await alice.delete("/users/me", { current_password: PASSWORD });

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { email: "alice@example.com", password: PASSWORD },
    });

    expect(res.statusCode).toBe(409);
  });

  it("requires authentication and a body", async () => {
    const anonymous = await app.inject({
      method: "DELETE",
      url: "/api/v1/users/me",
      payload: { current_password: PASSWORD },
    });

    expect(anonymous.statusCode).toBe(401);
    expect((await alice.delete("/users/me", {})).statusCode).toBe(400);
  });
});
