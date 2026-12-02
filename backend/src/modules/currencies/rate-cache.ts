import { z } from "zod";
import type { RedisClient } from "../../infrastructure/redis/client.js";
import type { LiveRate, RateLogger, RateProviderName } from "./rates.types.js";

/** How long current Monobank rates count as fresh (specification). */
export const FRESH_TTL_SECONDS = 15 * 60;

/** How long the last known rate is kept for outages; shown with its timestamp. */
export const LAST_KNOWN_TTL_SECONDS = 30 * 24 * 60 * 60;

/** The few Redis operations the cache needs, so tests can use an in-memory store. */
export interface RateStore {
  mget(keys: string[]): Promise<(string | null)[]>;
  setMany(entries: { key: string; value: string; ttlSeconds: number }[]): Promise<void>;
}

export function redisRateStore(redis: RedisClient): RateStore {
  return {
    mget: (keys) => redis.mget(...keys),

    async setMany(entries) {
      const pipeline = redis.pipeline();

      for (const entry of entries) pipeline.set(entry.key, entry.value, "EX", entry.ttlSeconds);

      await pipeline.exec();
    },
  };
}

const cachedSchema = z.object({
  currency: z.string(),
  rate: z.string(),
  provider: z.enum(["nbu", "monobank"]),
  effectiveAt: z.string(),
  fetchedAt: z.string(),
});

// Keys carry the provider and the pair; "v1" lets the value format change.
const freshKey = (provider: RateProviderName, currency: string) =>
  `rates:v1:fresh:${provider}:${currency}:UAH`;

const lastKey = (currency: string) => `rates:v1:last:${currency}:UAH`;

/**
 * Cache of current rates. Only validated provider answers are written, so a
 * failure or a malformed answer is never cached as a rate. Redis errors are
 * logged and treated as a cache miss: a rate lookup does not depend on Redis.
 */
export function createRateCache(store: RateStore | undefined, logger: RateLogger) {
  async function read(keys: string[]): Promise<Map<string, LiveRate>> {
    const found = new Map<string, LiveRate>();

    if (!store || keys.length === 0) return found;

    try {
      const values = await store.mget(keys);

      for (const value of values) {
        if (value === null) continue;

        const parsed = cachedSchema.safeParse(JSON.parse(value));

        if (parsed.success) found.set(parsed.data.currency, { ...parsed.data, stale: false });
      }
    } catch (err) {
      logger.warn({ err: { message: (err as Error).message } }, "Rate cache read failed");
    }

    return found;
  }

  return {
    /** Fresh (under 15 minutes) rates of one provider, by currency. */
    getFresh: (provider: RateProviderName, currencies: readonly string[]) =>
      read(currencies.map((currency) => freshKey(provider, currency))),

    /** The newest rate ever cached per currency, whatever its age or provider. */
    getLastKnown: (currencies: readonly string[]) => read(currencies.map(lastKey)),

    async put(rates: readonly LiveRate[]): Promise<void> {
      if (!store || rates.length === 0) return;

      const entries = rates.flatMap((rate) => {
        const { stale: _stale, ...value } = rate;
        const json = JSON.stringify(value);

        return [
          {
            key: freshKey(rate.provider, rate.currency),
            value: json,
            ttlSeconds: FRESH_TTL_SECONDS,
          },
          { key: lastKey(rate.currency), value: json, ttlSeconds: LAST_KNOWN_TTL_SECONDS },
        ];
      });

      try {
        await store.setMany(entries);
      } catch (err) {
        logger.warn({ err: { message: (err as Error).message } }, "Rate cache write failed");
      }
    },
  };
}

export type RateCache = ReturnType<typeof createRateCache>;
