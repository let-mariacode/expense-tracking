import { pino } from "pino";
import { describe, expect, it } from "vitest";

import {
  createRateCache,
  FRESH_TTL_SECONDS,
  LAST_KNOWN_TTL_SECONDS,
  type RateStore,
} from "./rate-cache.js";
import type { LiveRate } from "./rates.types.js";

const logger = pino({ level: "silent" });

function memoryStore() {
  const data = new Map<string, { value: string; ttlSeconds: number }>();

  const store: RateStore = {
    mget: async (keys) => keys.map((key) => data.get(key)?.value ?? null),

    async setMany(entries) {
      for (const entry of entries) {
        data.set(entry.key, { value: entry.value, ttlSeconds: entry.ttlSeconds });
      }
    },
  };

  return { store, data };
}

const usd: LiveRate = {
  currency: "USD",
  rate: "41.4",
  provider: "monobank",
  effectiveAt: "2026-12-02T09:00:00.000Z",
  fetchedAt: "2026-12-02T09:30:00.000Z",
  stale: false,
};

describe("rate cache", () => {
  it("keys by provider and pair, with a 15 minute fresh TTL and a long last-known TTL", async () => {
    const { store, data } = memoryStore();

    await createRateCache(store, logger).put([usd]);

    expect(data.get("rates:v1:fresh:monobank:USD:UAH")?.ttlSeconds).toBe(FRESH_TTL_SECONDS);
    expect(FRESH_TTL_SECONDS).toBe(900);
    expect(data.get("rates:v1:last:USD:UAH")?.ttlSeconds).toBe(LAST_KNOWN_TTL_SECONDS);
  });

  it("reads back fresh rates per provider and the last known rate", async () => {
    const { store } = memoryStore();
    const cache = createRateCache(store, logger);

    await cache.put([usd]);

    expect((await cache.getFresh("monobank", ["USD", "EUR"])).get("USD")?.rate).toBe("41.4");
    expect((await cache.getFresh("nbu", ["USD"])).size).toBe(0);
    expect((await cache.getLastKnown(["USD"])).get("USD")?.provider).toBe("monobank");
  });

  it("ignores malformed cached values", async () => {
    const { store, data } = memoryStore();

    data.set("rates:v1:fresh:monobank:USD:UAH", { value: '{"rate": 5}', ttlSeconds: 1 });

    expect((await createRateCache(store, logger).getFresh("monobank", ["USD"])).size).toBe(0);
  });

  it("treats a failing store as a miss and never throws", async () => {
    const broken: RateStore = {
      mget: async () => {
        throw new Error("redis down");
      },
      setMany: async () => {
        throw new Error("redis down");
      },
    };

    const cache = createRateCache(broken, logger);

    expect((await cache.getFresh("monobank", ["USD"])).size).toBe(0);
    await expect(cache.put([usd])).resolves.toBeUndefined();
  });

  it("works without a store", async () => {
    const cache = createRateCache(undefined, logger);

    await cache.put([usd]);

    expect((await cache.getFresh("monobank", ["USD"])).size).toBe(0);
  });
});
