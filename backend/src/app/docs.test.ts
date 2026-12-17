import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Database } from "../infrastructure/database/client.js";
import { createTestDatabase, testAuthConfig } from "../test/test-app.js";

import { buildApp } from "./app.js";
import type { DocsConfig } from "./docs.js";

let db: Database;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(() => closeDb());

async function appWith(docs: DocsConfig): Promise<FastifyInstance> {
  const app = await buildApp({ db, auth: testAuthConfig, docs });

  await app.ready();

  return app;
}

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

describe("API documentation access", () => {
  it("is served to everyone when open", async () => {
    const app = await appWith({ mode: "open" });

    expect((await app.inject({ method: "GET", url: "/docs/json" })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: "/docs/" })).statusCode).toBe(200);

    await app.close();
  });

  it("does not exist when off, and the API still works", async () => {
    const app = await appWith({ mode: "off" });

    for (const url of ["/docs", "/docs/", "/docs/json", "/docs/static/index.html"]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(404);
    }

    expect((await app.inject({ method: "GET", url: "/health" })).statusCode).toBe(200);

    await app.close();
  });

  describe("when protected", () => {
    let app: FastifyInstance;

    beforeAll(async () => {
      app = await appWith({
        mode: "protected",
        username: "docs-reader",
        password: "a-long-docs-password",
      });
    });

    afterAll(() => app.close());

    it("asks for credentials", async () => {
      const res = await app.inject({ method: "GET", url: "/docs/json" });

      expect(res.statusCode).toBe(401);
      expect(res.headers["www-authenticate"]).toContain("Basic");
      expect(res.body).not.toContain("openapi");
    });

    it.each([
      ["a wrong password", basic("docs-reader", "nope")],
      ["a wrong user", basic("someone", "a-long-docs-password")],
      ["a bearer token", "Bearer abc"],
      ["a malformed header", "Basic !!!"],
    ])("refuses %s", async (_name, authorization) => {
      const res = await app.inject({
        method: "GET",
        url: "/docs/json",
        headers: { authorization },
      });

      expect(res.statusCode).toBe(401);
    });

    it("serves the document and the UI with the right credentials", async () => {
      const headers = { authorization: basic("docs-reader", "a-long-docs-password") };

      expect((await app.inject({ method: "GET", url: "/docs/json", headers })).statusCode).toBe(
        200,
      );

      expect((await app.inject({ method: "GET", url: "/docs/", headers })).statusCode).toBe(200);
    });

    it("leaves the API routes alone", async () => {
      expect((await app.inject({ method: "GET", url: "/api/v1/currencies" })).statusCode).toBe(200);
    });
  });
});
