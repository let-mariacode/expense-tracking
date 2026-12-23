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
    expect(config.auth.rateLimit).toEqual({ max: 10, refreshMax: 60, windowSeconds: 60 });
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

  it("refuses the example JWT secret in production, without echoing it", () => {
    const production = { ...valid, NODE_ENV: "production", REDIS_URL: "redis://127.0.0.1:6379" };

    const placeholder = "replace_me_with_a_random_secret_of_32_plus_chars";

    expect(() => loadConfig({ ...production, JWT_ACCESS_SECRET: placeholder })).toThrow(
      /JWT_ACCESS_SECRET/,
    );

    expect(() => loadConfig({ ...production, JWT_ACCESS_SECRET: placeholder })).not.toThrow(
      new RegExp(placeholder),
    );

    expect(() => loadConfig(production)).not.toThrow();
    expect(() => loadConfig({ ...valid, JWT_ACCESS_SECRET: placeholder })).not.toThrow();
  });

  it("requires DATABASE_URL", () => {
    expect(() => loadConfig({ JWT_ACCESS_SECRET: valid.JWT_ACCESS_SECRET })).toThrow(
      /DATABASE_URL/,
    );
  });
});

describe("loadConfig REDIS_URL", () => {
  it("is optional outside production, and an empty value means unset", () => {
    expect(loadConfig(valid).redisUrl).toBeUndefined();
    expect(loadConfig({ ...valid, REDIS_URL: "" }).redisUrl).toBeUndefined();

    expect(loadConfig({ ...valid, REDIS_URL: "redis://127.0.0.1:6379" }).redisUrl).toBe(
      "redis://127.0.0.1:6379",
    );
  });

  it("is required in production", () => {
    expect(() => loadConfig({ ...valid, NODE_ENV: "production" })).toThrow(/REDIS_URL/);

    expect(
      loadConfig({ ...valid, NODE_ENV: "production", REDIS_URL: "rediss://cache:6380/0" }).redisUrl,
    ).toBe("rediss://cache:6380/0");
  });

  it("rejects non-Redis URLs without echoing them", () => {
    expect(() => loadConfig({ ...valid, REDIS_URL: "http://secret-host:1" })).toThrow(/REDIS_URL/);

    expect(() => loadConfig({ ...valid, REDIS_URL: "http://secret-host:1" })).not.toThrow(
      /secret-host/,
    );
  });
});

describe("loadConfig: documentation access, logging and alerts", () => {
  const production = {
    ...valid,
    NODE_ENV: "production",
    REDIS_URL: "redis://127.0.0.1:6379",
  };

  it("opens the documentation in development and closes it in production", () => {
    expect(loadConfig(valid).docs).toEqual({ mode: "open" });
    expect(loadConfig(production).docs).toEqual({ mode: "off" });
  });

  it("refuses open documentation in production", () => {
    expect(() => loadConfig({ ...production, DOCS_MODE: "open" })).toThrow(/DOCS_MODE/);
  });

  it("protects the documentation with credentials", () => {
    const config = loadConfig({
      ...production,
      DOCS_MODE: "protected",
      DOCS_USERNAME: "reader",
      DOCS_PASSWORD: "a-long-docs-password",
    });

    expect(config.docs).toEqual({
      mode: "protected",
      username: "reader",
      password: "a-long-docs-password",
    });
  });

  it("needs credentials, and a long password, for protected mode without echoing them", () => {
    expect(() => loadConfig({ ...production, DOCS_MODE: "protected" })).toThrow(/DOCS_PASSWORD/);

    expect(() =>
      loadConfig({
        ...production,
        DOCS_MODE: "protected",
        DOCS_USERNAME: "reader",
        DOCS_PASSWORD: "short-secret",
      }),
    ).not.toThrow(/short-secret/);

    expect(() =>
      loadConfig({
        ...production,
        DOCS_MODE: "protected",
        DOCS_USERNAME: "reader",
        DOCS_PASSWORD: "short-secret",
      }),
    ).toThrow(/DOCS_PASSWORD/);
  });

  it("reads the log level and the alert webhook, both optional", () => {
    expect(loadConfig(valid)).toMatchObject({ logLevel: "info", alertWebhookUrl: undefined });

    expect(
      loadConfig({ ...valid, LOG_LEVEL: "debug", ALERT_WEBHOOK_URL: "https://alerts.example/h" }),
    ).toMatchObject({ logLevel: "debug", alertWebhookUrl: "https://alerts.example/h" });

    expect(() => loadConfig({ ...valid, LOG_LEVEL: "loud" })).toThrow(/LOG_LEVEL/);
  });
});
