import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestApp, createTestDatabase } from "../test/test-app.js";

describe("app", () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;

  beforeAll(async () => {
    const database = await createTestDatabase();

    closeDb = database.close;
    app = await createTestApp(database.db);
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it("GET /health returns ok", async () => {
    const res = await app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok" });
  });

  it("GET /health/ready reports the backing services", async () => {
    const res = await app.inject({ method: "GET", url: "/health/ready" });

    expect(res.statusCode).toBe(200);

    expect(res.json()).toEqual({
      status: "ok",
      checks: { database: "ok", migrations: "ok", redis: "not_configured" },
    });
  });

  it("GET /api/v1/currencies lists supported currencies without authentication", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/currencies" });

    expect(res.statusCode).toBe(200);

    const { currencies } = res.json<{ currencies: { code: string; minor_units: number }[] }>();
    const codes = currencies.map((c) => c.code);

    expect(currencies).toContainEqual({ code: "UAH", minor_units: 2 });
    expect(currencies).toContainEqual({ code: "JPY", minor_units: 0 });
    expect(codes).not.toContain("KWD");
    expect(codes).toEqual(codes.toSorted());
  });

  it("unknown routes use the standard error shape", async () => {
    const res = await app.inject({ method: "GET", url: "/api/v1/nope" });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: "not_found", message: "Route not found" } });
  });

  it("publishes an OpenAPI document with the auth routes", async () => {
    const res = await app.inject({ method: "GET", url: "/docs/json" });

    expect(res.statusCode).toBe(200);

    const doc = res.json<{ paths: Record<string, unknown> }>();

    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/auth/register",
        "/api/v1/auth/login",
        "/api/v1/auth/refresh",
        "/api/v1/auth/logout",
        "/api/v1/users/me",
        "/api/v1/currencies",
      ]),
    );
  });
});

describe("app readiness with a database that is down", () => {
  it("returns 503 without internal details", async () => {
    const database = await createTestDatabase();
    const app = await createTestApp(database.db);

    await database.close();

    const res = await app.inject({ method: "GET", url: "/health/ready" });

    expect(res.statusCode).toBe(503);

    expect(res.json()).toEqual({
      status: "unavailable",
      checks: { database: "unavailable", migrations: "unknown", redis: "not_configured" },
    });

    await app.close();
  });
});
