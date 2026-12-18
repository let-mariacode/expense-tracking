import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { loadConfig } from "../../../app/config/env.js";
import { SUPPORTED_CURRENCIES } from "../../../shared/money/currencies.js";

import { STATEMENT_WINDOW_MS, type StatementItem } from "./client.js";
import { CURRENCY_BY_NUMBER } from "./currency-codes.js";
import { createHttpMonobankClient } from "./http-client.js";
import { toTransaction } from "./mapping.js";
import { historyProgress } from "./service.js";
import { createTokenCipher, parseTokenKeys } from "./token-cipher.js";

const key = () => randomBytes(32).toString("base64");

const item = (fields: Partial<StatementItem> = {}): StatementItem => ({
  id: "tx-1",
  time: 1_790_000_000,
  description: "Покупка",
  hold: false,
  amount: -95_000,
  operationAmount: -95_000,
  currencyCode: 980,
  ...fields,
});

describe("token cipher", () => {
  const first = `1:${key()}`;

  it("round-trips with a fresh nonce every time and never stores the token", () => {
    const cipher = createTokenCipher(parseTokenKeys(first));
    const a = cipher.encrypt("secret-token", "user-1");
    const b = cipher.encrypt("secret-token", "user-1");

    expect(cipher.decrypt(a, "user-1")).toBe("secret-token");
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    expect(JSON.stringify(a)).not.toContain("secret-token");
  });

  it("rejects another user, a changed ciphertext and an unknown key version", () => {
    const cipher = createTokenCipher(parseTokenKeys(first));
    const encrypted = cipher.encrypt("secret-token", "user-1");
    const changed = Buffer.from(encrypted.ciphertext, "base64");

    changed[0] = (changed[0] ?? 0) ^ 1;

    expect(() => cipher.decrypt(encrypted, "user-2")).toThrow(/authenticate/);

    expect(() =>
      cipher.decrypt({ ...encrypted, ciphertext: changed.toString("base64") }, "user-1"),
    ).toThrow(/authenticate/);

    expect(() => cipher.decrypt({ ...encrypted, keyVersion: 9 }, "user-1")).toThrow(/version 9/);
  });

  it("writes with the newest key and still reads the older one", () => {
    const old = createTokenCipher(parseTokenKeys(first)).encrypt("t", "u");
    const rotated = createTokenCipher(parseTokenKeys(`${first},2:${key()}`));

    expect(rotated.decrypt(old, "u")).toBe("t");
    expect(rotated.encrypt("t", "u").keyVersion).toBe(2);
  });

  it("refuses short or malformed keys without echoing them", () => {
    const short = randomBytes(16).toString("base64");

    expect(() => parseTokenKeys(`1:${short}`)).toThrow(/32-byte/);
    expect(() => parseTokenKeys(`1:${short}`)).not.toThrow(new RegExp(short.slice(0, 8)));
    expect(() => parseTokenKeys(key())).toThrow(/32-byte/);
  });
});

describe("configuration", () => {
  const env = {
    DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db",
    JWT_ACCESS_SECRET: "a".repeat(32),
  };

  it("uses the fake bank by default outside production", () => {
    expect(loadConfig(env).monobank).toEqual({
      mode: "fake",
      tokenKeys: undefined,
      publicBaseUrl: undefined,
    });
  });

  it("is off by default in production and never fake there", () => {
    const production = { ...env, NODE_ENV: "production", REDIS_URL: "redis://cache:6379" };

    expect(loadConfig(production).monobank.mode).toBe("disabled");
    expect(() => loadConfig({ ...production, MONOBANK_MODE: "fake" })).toThrow(/MONOBANK_MODE/);
  });

  it("accepts only an HTTPS public URL", () => {
    expect(loadConfig({ ...env, PUBLIC_BASE_URL: "https://a.test/" }).monobank.publicBaseUrl).toBe(
      "https://a.test",
    );

    expect(() => loadConfig({ ...env, PUBLIC_BASE_URL: "http://a.test" })).toThrow(
      /PUBLIC_BASE_URL/,
    );
  });
});

describe("statement item mapping", () => {
  it("converts minor units without floating point", () => {
    expect(toTransaction(item({ amount: -1, operationAmount: -1 }), "UAH")).toMatchObject({
      amount: "-0.01",
      settlementAmount: "-0.01",
      currency: "UAH",
      providerTransactionId: "tx-1",
    });

    expect(
      toTransaction(item({ amount: -500, operationAmount: -500, currencyCode: 392 }), "JPY"),
    ).toMatchObject({ amount: "-500", currency: "JPY" });
  });

  it("keeps the original currency of a foreign purchase", () => {
    const mapped = toTransaction(
      item({ amount: -214_000, operationAmount: -4_500, currencyCode: 978 }),
      "UAH",
    );

    expect(mapped).toMatchObject({
      amount: "-45.00",
      currency: "EUR",
      settlementAmount: "-2140.00",
    });
  });

  it.each([
    ["account currency with another amount", { operationAmount: -4_500 }],
    ["an unsupported currency", { operationAmount: -4_500, currencyCode: 414 }],
    ["opposite signs", { operationAmount: 4_500, currencyCode: 978 }],
  ])("records only the charged amount for %s", (_name, fields) => {
    expect(toTransaction(item(fields), "UAH")).toMatchObject({
      amount: "-950.00",
      currency: "UAH",
      settlementAmount: "-950.00",
    });
  });

  it("skips a movement of no money", () => {
    expect(toTransaction(item({ amount: 0, operationAmount: 0 }), "UAH")).toBeUndefined();
  });

  it("knows the numeric code of every supported currency", () => {
    const known = new Set(CURRENCY_BY_NUMBER.values());

    expect(SUPPORTED_CURRENCIES.filter((code) => !known.has(code))).toEqual([]);
  });
});

describe("HTTP client (mocked responses only)", () => {
  const respond = (status: number, body: unknown) => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];

    const client = createHttpMonobankClient({
      baseUrl: "https://bank.test",
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });

        return new Response(JSON.stringify(body), { status });
      },
    });

    return { client, calls };
  };

  const range = { accountId: "a/b", from: new Date(1_000_000), to: new Date(2_000_000) };

  it("calls the documented statement path with the token header", async () => {
    const { client, calls } = respond(200, [item()]);

    await expect(client.getStatement("tok", range)).resolves.toHaveLength(1);
    expect(calls[0]?.url).toBe("https://bank.test/personal/statement/a%2Fb/1000/2000");
    expect(calls[0]?.init?.headers).toMatchObject({ "X-Token": "tok" });
  });

  it.each([
    [403, "invalid_token"],
    [429, "rate_limited"],
    [500, "unavailable"],
  ])("turns HTTP %i into %s", async (status, kind) => {
    await expect(respond(status, {}).client.getClientInfo("tok")).rejects.toMatchObject({ kind });
  });

  it("rejects an unexpected body, including fractional amounts", async () => {
    const { client } = respond(200, [item({ amount: -1.5 })]);

    await expect(client.getStatement("tok", range)).rejects.toMatchObject({ kind: "unavailable" });
  });
});

describe("historyProgress", () => {
  const from = new Date("2026-12-01T00:00:00.000Z");
  const back = (windows: number) => new Date(from.getTime() - windows * STATEMENT_WINDOW_MS);

  const account = (fields: Partial<Parameters<typeof historyProgress>[0]> = {}) =>
    ({
      historyFrom: from,
      backfillTarget: back(3),
      backfillOrigin: from,
      backfillPageTo: null,
      ...fields,
    }) as Parameters<typeof historyProgress>[0];

  it("is null when no older history is being loaded", () => {
    expect(historyProgress(account({ backfillTarget: null }))).toBeNull();
  });

  it("counts statement windows from the origin of the load", () => {
    expect(historyProgress(account())).toEqual({
      total_requests: 3,
      done_requests: 0,
      remaining_requests: 3,
    });

    expect(historyProgress(account({ historyFrom: back(1) }))).toEqual({
      total_requests: 3,
      done_requests: 1,
      remaining_requests: 2,
    });
  });

  it("follows the page cursor and rounds a partial window up", () => {
    expect(historyProgress(account({ backfillPageTo: back(1.5) }))).toEqual({
      total_requests: 3,
      done_requests: 1,
      remaining_requests: 2,
    });
  });

  it("keeps one request remaining until the target is cleared", () => {
    expect(historyProgress(account({ historyFrom: back(3) }))?.remaining_requests).toBe(1);
  });

  it("falls back to the loaded history when the origin is unknown", () => {
    const progress = historyProgress(account({ backfillOrigin: null, historyFrom: back(1) }));

    expect(progress).toEqual({ total_requests: 2, done_requests: 0, remaining_requests: 2 });
  });
});
