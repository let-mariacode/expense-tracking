import { eq, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { refreshTokens, users } from "../../infrastructure/database/schema/index.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

import { hashRefreshToken } from "./refresh-token.js";

interface Tokens {
  token_type: string;
  access_token: string;
  expires_in: number;
  refresh_token_expires_at: string;
}

interface AuthBody {
  user: { id: string; email: string; base_currency: string };
  tokens: Tokens;
}

type InjectResponse = Awaited<ReturnType<FastifyInstance["inject"]>>;

const PASSWORD = "correct horse battery";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;

beforeAll(async () => {
  const database = await createTestDatabase();

  db = database.db;
  closeDb = database.close;
  app = await createTestApp(db);
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(() => truncateAll(db));

function register(body: Record<string, unknown>) {
  return app.inject({ method: "POST", url: "/api/v1/auth/register", payload: body });
}

function login(body: Record<string, unknown>) {
  return app.inject({ method: "POST", url: "/api/v1/auth/login", payload: body });
}

function refreshCookie(res: InjectResponse) {
  return res.cookies.find((c) => c.name === "refresh_token");
}

function refresh(token?: string) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/refresh",
    cookies: token ? { refresh_token: token } : {},
  });
}

function logout(token?: string) {
  return app.inject({
    method: "POST",
    url: "/api/v1/auth/logout",
    cookies: token ? { refresh_token: token } : {},
  });
}

async function rotate(token: string): Promise<{ refreshToken: string; tokens: Tokens }> {
  const res = await refresh(token);

  expect(res.statusCode).toBe(200);

  const refreshToken = refreshCookie(res)?.value;

  if (!refreshToken) throw new Error("No refresh cookie set");

  return { refreshToken, tokens: res.json<{ tokens: Tokens }>().tokens };
}

function me(accessToken?: string) {
  return app.inject({
    method: "GET",
    url: "/api/v1/users/me",
    headers: accessToken ? { authorization: `Bearer ${accessToken}` } : {},
  });
}

async function registered(
  email = "user@example.com",
): Promise<AuthBody & { refreshToken: string }> {
  const res = await register({ email, password: PASSWORD });

  expect(res.statusCode).toBe(201);

  const refreshToken = refreshCookie(res)?.value;

  if (!refreshToken) throw new Error("No refresh cookie set");

  return { ...res.json<AuthBody>(), refreshToken };
}

describe("POST /api/v1/auth/register", () => {
  it("creates a user with UAH as the default base currency and returns tokens", async () => {
    const res = await register({ email: "  New.User@Example.COM ", password: PASSWORD });

    expect(res.statusCode).toBe(201);

    const body = res.json<AuthBody>();

    expect(body.user).toMatchObject({ email: "new.user@example.com", base_currency: "UAH" });
    expect(body.tokens.token_type).toBe("Bearer");
    expect(body.tokens.expires_in).toBe(900);

    const claims = JSON.parse(
      Buffer.from(body.tokens.access_token.split(".")[1] ?? "", "base64url").toString(),
    ) as { sub: string; iat: number; exp: number };

    expect(claims.sub).toBe(body.user.id);
    expect(claims.exp - claims.iat).toBe(900);

    expect(res.body).not.toContain("password");
    expect(res.body).not.toContain("argon2");
    expect(res.body).not.toContain('refresh_token"');
  });

  it("sets the refresh token as an HttpOnly, Secure, SameSite=Strict cookie scoped to auth", async () => {
    const res = await register({ email: "c@example.com", password: PASSWORD });

    const cookie = refreshCookie(res);

    expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(cookie).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "Strict",
      path: "/api/v1/auth",
    });

    expect(cookie?.expires?.toISOString()).toBe(
      res.json<AuthBody>().tokens.refresh_token_expires_at,
    );

    expect(res.body).not.toContain(cookie?.value ?? "missing");
  });

  it("stores an Argon2id hash, never the plaintext password", async () => {
    await registered();

    const [row] = await db.select().from(users);

    expect(row?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(row?.passwordHash).not.toContain(PASSWORD);
  });

  it("stores only the hash of the refresh token", async () => {
    const { refreshToken } = await registered();

    const rows = await db.select().from(refreshTokens);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.tokenHash).toBe(hashRefreshToken(refreshToken));
  });

  it("accepts another ISO 4217 base currency", async () => {
    const res = await register({
      email: "a@example.com",
      password: PASSWORD,
      base_currency: "EUR",
    });

    expect(res.statusCode).toBe(201);
    expect(res.json<AuthBody>().user.base_currency).toBe("EUR");
  });

  it.each([
    ["lowercase currency", { email: "a@example.com", password: PASSWORD, base_currency: "eur" }],
    ["unknown currency", { email: "a@example.com", password: PASSWORD, base_currency: "XYZ" }],
    ["3-decimal currency", { email: "a@example.com", password: PASSWORD, base_currency: "KWD" }],
    ["short password", { email: "a@example.com", password: "short" }],
    ["invalid email", { email: "not-an-email", password: PASSWORD }],
    ["unknown field", { email: "a@example.com", password: PASSWORD, is_admin: true }],
    ["missing password", { email: "a@example.com" }],
  ])("rejects %s with 400", async (_name, body) => {
    const res = await register(body);

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "validation_error" } });
  });

  it("returns 409 when the email is already registered, ignoring case", async () => {
    await registered("dup@example.com");

    const res = await register({ email: "DUP@example.com", password: PASSWORD });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "email_taken" } });
  });

  it("does not create duplicates under concurrent registration", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => register({ email: "race@example.com", password: PASSWORD })),
    );

    const codes = results.map((r) => r.statusCode).toSorted();

    expect(codes).toEqual([201, 409, 409, 409, 409]);

    const rows = await db.select().from(users);

    expect(rows).toHaveLength(1);
  });
});

describe("POST /api/v1/auth/login", () => {
  it("returns tokens for valid credentials, with case-insensitive email", async () => {
    const { user } = await registered("login@example.com");

    const res = await login({ email: "LOGIN@example.com", password: PASSWORD });

    expect(res.statusCode).toBe(200);

    const body = res.json<AuthBody>();

    expect(body.user.id).toBe(user.id);

    expect((await me(body.tokens.access_token)).statusCode).toBe(200);
  });

  it("gives the same 401 for a wrong password and an unknown email", async () => {
    await registered("login@example.com");

    const wrongPassword = await login({ email: "login@example.com", password: "wrong password!" });
    const unknownEmail = await login({ email: "nobody@example.com", password: PASSWORD });

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());

    expect(wrongPassword.json()).toEqual({
      error: { code: "invalid_credentials", message: "Invalid email or password" },
    });
  });
});

describe("GET/PATCH /api/v1/users/me", () => {
  it("requires a bearer token", async () => {
    const res = await me();

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: "unauthorized" } });
  });

  it.each([
    ["garbage", "not-a-jwt"],
    [
      "foreign signature",
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjMifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
    ],
    ["unsigned", "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIxMjMifQ."],
  ])("rejects a %s token", async (_name, token) => {
    expect((await me(token)).statusCode).toBe(401);
  });

  it("rejects an expired access token", async () => {
    const shortApp = await createTestApp(db, { accessTokenTtlSeconds: 1 });

    try {
      const res = await shortApp.inject({
        method: "POST",
        url: "/api/v1/auth/register",
        payload: { email: "exp@example.com", password: PASSWORD },
      });

      const { tokens } = res.json<AuthBody>();

      await new Promise((resolve) => setTimeout(resolve, 1100));

      expect((await me(tokens.access_token)).statusCode).toBe(401);
    } finally {
      await shortApp.close();
    }
  });

  it("returns the profile of the token owner only", async () => {
    const alice = await registered("alice@example.com");

    await registered("bob@example.com");

    const res = await me(alice.tokens.access_token);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: alice.user.id, email: "alice@example.com" });
  });

  it("returns 401 when the user no longer exists", async () => {
    const { user, tokens } = await registered();

    await db.delete(users).where(eq(users.id, user.id));

    expect((await me(tokens.access_token)).statusCode).toBe(401);
  });

  it("updates the base currency", async () => {
    const { tokens } = await registered();

    const res = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me",
      headers: { authorization: `Bearer ${tokens.access_token}` },
      payload: { base_currency: "USD" },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ base_currency: "USD" });

    expect((await me(tokens.access_token)).json()).toMatchObject({ base_currency: "USD" });
  });

  it.each([
    [{ base_currency: "usd" }],
    [{ base_currency: "ABC" }],
    [{ base_currency: "BHD" }],
    [{ email: "other@example.com" }],
  ])("rejects an invalid update %j", async (payload) => {
    const { tokens } = await registered();

    const res = await app.inject({
      method: "PATCH",
      url: "/api/v1/users/me",
      headers: { authorization: `Bearer ${tokens.access_token}` },
      payload,
    });

    expect(res.statusCode).toBe(400);
  });
});

describe("refresh token rotation (cookie)", () => {
  it("issues a new access token and rotates the cookie", async () => {
    const { refreshToken } = await registered();

    const next = await rotate(refreshToken);

    expect(next.refreshToken).not.toBe(refreshToken);
    expect((await me(next.tokens.access_token)).statusCode).toBe(200);
  });

  it("ignores a refresh token sent in the body", async () => {
    const { refreshToken } = await registered();

    const res = await app.inject({
      method: "POST",
      url: "/api/v1/auth/refresh",
      payload: { refresh_token: refreshToken },
    });

    expect(res.statusCode).toBe(401);
  });

  it("returns 401 and clears the cookie when it is missing", async () => {
    const res = await refresh();

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: "invalid_refresh_token" } });
    expect(refreshCookie(res)).toMatchObject({ value: "", path: "/api/v1/auth" });
  });

  it("revokes the whole family when a used refresh token is replayed", async () => {
    const { refreshToken } = await registered();
    const next = await rotate(refreshToken);

    const replay = await refresh(refreshToken);

    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ error: { code: "invalid_refresh_token" } });
    expect(refreshCookie(replay)?.value).toBe("");

    expect((await refresh(next.refreshToken)).statusCode).toBe(401);
  });

  it("does not affect other logins of the same user", async () => {
    const first = await registered();
    const secondLogin = await login({ email: "user@example.com", password: PASSWORD });

    const second = refreshCookie(secondLogin)?.value ?? "";

    await rotate(first.refreshToken);
    await refresh(first.refreshToken);

    expect((await refresh(second)).statusCode).toBe(200);
  });

  it("rejects an expired refresh token", async () => {
    const { refreshToken } = await registered();

    await db.update(refreshTokens).set({ expiresAt: sql`now() - interval '1 second'` });

    expect((await refresh(refreshToken)).statusCode).toBe(401);
  });

  it("rejects an unknown or oversized refresh token", async () => {
    expect((await refresh("x".repeat(43))).statusCode).toBe(401);
    expect((await refresh("x".repeat(1000))).statusCode).toBe(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("revokes the cookie token and its rotated successors, and clears the cookie", async () => {
    const { refreshToken } = await registered();
    const next = await rotate(refreshToken);

    const res = await logout(next.refreshToken);

    expect(res.statusCode).toBe(204);
    expect(refreshCookie(res)).toMatchObject({ value: "", path: "/api/v1/auth" });

    expect((await refresh(next.refreshToken)).statusCode).toBe(401);
  });

  it("returns 204 and clears the cookie without a token or with an unknown one", async () => {
    for (const token of [undefined, "unknown"]) {
      const res = await logout(token);

      expect(res.statusCode).toBe(204);
      expect(refreshCookie(res)?.value).toBe("");
    }
  });
});

describe("rate limiting", () => {
  it("limits auth endpoints per client", async () => {
    const limited = await createTestApp(db, { rateLimit: { max: 2, windowSeconds: 60 } });

    try {
      const attempt = () =>
        limited.inject({
          method: "POST",
          url: "/api/v1/auth/login",
          payload: { email: "x@example.com", password: "whatever" },
        });

      expect((await attempt()).statusCode).toBe(401);
      expect((await attempt()).statusCode).toBe(401);

      const third = await attempt();

      expect(third.statusCode).toBe(429);
      expect(third.json()).toMatchObject({ error: { code: "rate_limited" } });
    } finally {
      await limited.close();
    }
  });
});

describe("the refresh limit", () => {
  it("is apart from the login limit and wider", async () => {
    const limited = await createTestApp(db, {
      rateLimit: { max: 1, refreshMax: 3, windowSeconds: 60 },
    });

    try {
      const postRefresh = () => limited.inject({ method: "POST", url: "/api/v1/auth/refresh" });

      for (let i = 0; i < 3; i++) expect((await postRefresh()).statusCode).toBe(401);

      const fourth = await postRefresh();

      expect(fourth.statusCode).toBe(429);
      expect(fourth.headers["retry-after"]).toBeDefined();
    } finally {
      await limited.close();
    }
  });
});

describe("database constraints", () => {
  it("rejects non-lowercase emails and malformed currencies at the database level", async () => {
    await expect(
      db.insert(users).values({ email: "Upper@example.com", passwordHash: "x" }),
    ).rejects.toMatchObject({ cause: { code: "23514", constraint: "users_email_lowercase" } });

    await expect(
      db.insert(users).values({ email: "a@example.com", passwordHash: "x", baseCurrency: "us1" }),
    ).rejects.toMatchObject({ cause: { code: "23514", constraint: "users_base_currency_format" } });
  });
});
