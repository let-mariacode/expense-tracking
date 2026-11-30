import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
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
      ]),
    );
  });
});
