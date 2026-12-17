import { Writable } from "node:stream";

import Fastify from "fastify";
import { describe, expect, it } from "vitest";

import { createLogger, maskSecretsInUrl } from "./logger.js";

function capture() {
  const lines: string[] = [];

  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });

  return { lines, destination };
}

describe("maskSecretsInUrl", () => {
  it("hides the webhook secret and keeps the rest", () => {
    expect(maskSecretsInUrl("/api/v1/webhooks/monobank/s3cr3t-value?x=1")).toBe(
      "/api/v1/webhooks/monobank/[redacted]?x=1",
    );

    expect(maskSecretsInUrl("/api/v1/wallets")).toBe("/api/v1/wallets");
  });
});

describe("request logging", () => {
  it("never writes credentials, cookies, bodies or the webhook secret", async () => {
    const { lines, destination } = capture();
    const app = Fastify({ loggerInstance: createLogger({ name: "test", destination }) });

    app.post("/api/v1/webhooks/monobank/:secret", async () => ({ ok: true }));

    app.post("/login", async () => {
      throw new Error("boom");
    });

    await app.inject({
      method: "POST",
      url: "/api/v1/webhooks/monobank/very-secret-path-value",
      headers: { authorization: "Bearer jwt-secret-value", cookie: "refresh_token=cookie-secret" },
      payload: { password: "hunter2-password" },
    });

    await app.inject({
      method: "POST",
      url: "/login",
      headers: { authorization: "Bearer jwt-secret-value" },
      payload: { password: "hunter2-password" },
    });

    await app.close();

    const output = lines.join("");

    expect(output).toContain("incoming request");
    expect(output).toContain("[redacted]");

    for (const secret of [
      "very-secret-path-value",
      "jwt-secret-value",
      "cookie-secret",
      "hunter2-password",
    ]) {
      expect(output).not.toContain(secret);
    }
  });

  it("redacts credential fields in logged objects", () => {
    const { lines, destination } = capture();
    const logger = createLogger({ name: "test", destination });

    logger.info({ body: { password: "p-1", current_password: "p-2", new_password: "p-3" } }, "x");
    logger.info({ call: { apiKey: "key-1", secret: "s-1", token: "t-1" } }, "y");

    const output = lines.join("");

    for (const value of ["p-1", "p-2", "p-3", "key-1", "s-1", "t-1"]) {
      expect(output).not.toContain(value);
    }
  });
});
