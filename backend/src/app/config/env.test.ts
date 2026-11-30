import { describe, expect, it } from "vitest";
import { loadConfig } from "./env.js";

const valid = {
  DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
  JWT_ACCESS_SECRET: "a".repeat(32),
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const config = loadConfig(valid);

    expect(config.port).toBe(3000);
    expect(config.auth.accessTokenTtlSeconds).toBe(900);
    expect(config.auth.refreshTokenTtlDays).toBe(30);
    expect(config.auth.rateLimit).toEqual({ max: 10, windowSeconds: 60 });
  });

  it("rejects a short JWT secret without echoing its value", () => {
    expect(() => loadConfig({ ...valid, JWT_ACCESS_SECRET: "tooshort-secret" })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
    expect(() => loadConfig({ ...valid, JWT_ACCESS_SECRET: "tooshort-secret" })).not.toThrow(
      /tooshort-secret/,
    );
  });

  it("keeps the refresh cookie Secure unless explicitly disabled", () => {
    expect(loadConfig(valid).auth.refreshCookieSecure).toBe(true);
    expect(loadConfig({ ...valid, REFRESH_COOKIE_SECURE: "false" }).auth.refreshCookieSecure).toBe(
      false,
    );
    expect(() => loadConfig({ ...valid, REFRESH_COOKIE_SECURE: "maybe" })).toThrow(
      /REFRESH_COOKIE_SECURE/,
    );
  });

  it("requires DATABASE_URL", () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: valid.JWT_ACCESS_SECRET })).toThrow(
      /DATABASE_URL/,
    );
  });
});
