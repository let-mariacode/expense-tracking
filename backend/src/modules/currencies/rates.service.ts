import type { Database } from "../../infrastructure/database/client.js";
import type { ExchangeRateRow } from "../../infrastructure/database/schema/index.js";
import { createPacer, forEachPaced } from "../../shared/async/pacer.js";
import { isSupportedCurrency } from "../../shared/money/currencies.js";
import type { RateCache } from "./rate-cache.js";
import { convertAmount, MissingRateError } from "./conversion.js";
import { createExchangeRatesRepository, kyivDate } from "./exchange-rates.repository.js";
import { findRateJumps } from "./rate-sanity.js";
import { NUMERIC_TO_ALPHA } from "./providers/iso-numeric.js";
import {
  PIVOT_CURRENCY,
  type CurrentRateProvider,
  type HistoricalRate,
  type HistoricalRateProvider,
  type LiveRate,
  type RateLogger,
  type RateResult,
  type UnavailableReason,
} from "./rates.types.js";

/** After a failed Monobank call, nothing asks it again for this long (it limits how often it can be asked). */
export const MONOBANK_COOLDOWN_MS = 60 * 1000;

/**
 * A card rate older than the 15 minutes of the cache but newer than this is
 * still served, marked stale, when Monobank cannot be reached: a card rate a
 * little old is a better answer than another kind of rate (the NBU's).
 */
export const MONOBANK_STALE_MAX_MS = 2 * 60 * 60 * 1000;

export interface RatesServiceDeps {
  db: Database;
  historical: HistoricalRateProvider;
  current: CurrentRateProvider;
  cache: RateCache;
  logger: RateLogger;
  now?: () => Date;
}

/** Converted amount of a transaction at the NBU rates of its own day. */
export type HistoricalConversion =
  | {
      status: "ok";
      amount: string;
      currency: string;
      /** Units of `currency` per 1 unit of the original; "1" when nothing was converted. */
      rate: string;
      /** The Kyiv date whose NBU rates were used; null when no conversion was needed. */
      rateDate: string | null;
    }
  | {
      status: "rate_unavailable";
      currency: string;
      reason: UnavailableReason;
      missingCurrencies: string[];
    };

/** Converted amount at current rates ("worth now"). */
export type LiveConversion =
  | {
      status: "ok";
      amount: string;
      currency: string;
      rate: string;
      /** The providers of the rates used (one per leg). */
      providers: string[];
      /** The fetch time of the older of the rates used. */
      asOf: string | null;
      stale: boolean;
    }
  | {
      status: "rate_unavailable";
      currency: string;
      reason: UnavailableReason;
      missingCurrencies: string[];
    };

/** Currencies the live source quotes: the "all rates" answer lists these. */
const LIVE_CURRENCIES = [...NUMERIC_TO_ALPHA.values()].filter(isSupportedCurrency);

const DATE_LOOKUP_CONCURRENCY = 4;

/** Runs the tasks with at most `limit` in flight. */
async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>) {
  const results: R[] = Array.from({ length: items.length });
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next++;

      results[index] = await work(items[index] as T);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}

function worstReason(reasons: UnavailableReason[]): UnavailableReason {
  return reasons.includes("provider_unavailable") ? "provider_unavailable" : "not_published";
}

/** The currencies that need a rate: each once, without the pivot. */
const needingRates = (codes: readonly string[]) =>
  [...new Set(codes)].filter((code) => code !== PIVOT_CURRENCY);

/** The answer for each wanted currency of a day, from that day's stored rows. */
function storedResults(
  date: string,
  wanted: readonly string[],
  rows: readonly ExchangeRateRow[],
  failed: boolean,
): Map<string, RateResult<HistoricalRate>> {
  const byCurrency = new Map(rows.map((row) => [row.currency, row]));
  const results = new Map<string, RateResult<HistoricalRate>>();

  for (const currency of wanted) {
    const row = byCurrency.get(currency);

    results.set(
      currency,
      row
        ? {
            ok: true,
            value: {
              id: row.id,
              currency,
              // numeric(24, 12) keeps trailing zeros: "41.250000000000".
              rate: stripZeros(row.rate),
              provider: "nbu",
              date,
              effectiveDate: row.effectiveDate,
            },
          }
        : { ok: false, reason: failed ? "provider_unavailable" : "not_published" },
    );
  }

  return results;
}

export function createRatesService(deps: RatesServiceDeps) {
  const { db, historical, current, cache, logger } = deps;
  const now = deps.now ?? (() => new Date());
  const repo = createExchangeRatesRepository(db);

  // No new Monobank call before this instant, after a failure.
  let monobankRetryAt = 0;

  // One provider call at a time per key: concurrent requests share the answer.
  const inFlight = new Map<string, Promise<unknown>>();

  function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const running = inFlight.get(key) as Promise<T> | undefined;

    if (running) return running;

    const promise = run().finally(() => inFlight.delete(key));

    inFlight.set(key, promise);

    return promise;
  }

  /**
   * Makes sure the NBU rates of a day are stored. Returns false when the NBU
   * publishes nothing for that day (nothing is stored then, so a later call
   * asks again). Throws RateProviderError when the NBU cannot be reached.
   */
  async function ensureDay(date: string): Promise<boolean> {
    if ((await repo.findByDate(date)).length > 0) return true;

    return once(`nbu:${date}`, async () => {
      const rates = await historical.fetchRates(date);

      try {
        const jumps = findRateJumps(
          rates,
          await repo.neighbours(
            date,
            rates.map((item) => item.currency),
          ),
        );

        if (jumps.length > 0) {
          logger.warn({ date, jumps }, "NBU rate moved sharply against a stored day");
        }
      } catch (err) {
        logger.warn({ date, err: { message: (err as Error).message } }, "NBU rate check failed");
      }

      await repo.insertDay(date, rates);

      return rates.length > 0;
    });
  }

  /** Stored NBU rates of one day, fetching and storing the day when it is not stored yet. */
  async function getHistorical(
    date: string,
    currencies: readonly string[],
  ): Promise<Map<string, RateResult<HistoricalRate>>> {
    const wanted = [...new Set(currencies)].filter((code) => code !== PIVOT_CURRENCY);

    if (wanted.length === 0) return new Map();

    let failed = false;

    if ((await repo.findByDate(date, wanted)).length === 0) {
      try {
        await ensureDay(date);
      } catch (err) {
        failed = true;

        logger.warn({ date, err: { message: (err as Error).message } }, "NBU rates unavailable");
      }
    }

    return storedResults(date, wanted, await repo.findByDate(date, wanted), failed);
  }

  /**
   * Current UAH-per-unit rates. Monobank (cached 15 minutes) first, then the
   * NBU's rates of today, then the last known cached rate marked stale. Which
   * provider answered, and when, is part of every rate. Nothing is invented:
   * a currency nobody has a rate for is reported as unavailable.
   */
  async function getLive(currencies: readonly string[]) {
    const wanted = [...new Set(currencies)].filter((code) => code !== PIVOT_CURRENCY);
    const found = new Map<string, LiveRate>();
    let providerFailed = false;

    const missing = () => wanted.filter((code) => !found.has(code));

    if (wanted.length > 0) {
      for (const [code, rate] of await cache.getFresh("monobank", wanted)) found.set(code, rate);
    }

    if (missing().length > 0 && now().getTime() < monobankRetryAt) {
      providerFailed = true;
    } else if (missing().length > 0) {
      try {
        const rates = await once("monobank", () => current.fetchCurrentRates());
        const fetchedAt = now().toISOString();

        monobankRetryAt = 0;

        const live: LiveRate[] = rates.map((rate) => ({
          currency: rate.currency,
          rate: rate.rate,
          provider: "monobank",
          effectiveAt: rate.effectiveAt.toISOString(),
          fetchedAt,
          stale: false,
        }));

        await cache.put(live);

        for (const rate of live) if (wanted.includes(rate.currency)) found.set(rate.currency, rate);
      } catch (err) {
        providerFailed = true;
        monobankRetryAt = now().getTime() + MONOBANK_COOLDOWN_MS;

        logger.warn({ err: { message: (err as Error).message } }, "Monobank rates unavailable");
      }
    }

    // Monobank could not be asked: its own last rate, if recent, before another provider's.
    if (providerFailed && missing().length > 0) {
      for (const [code, rate] of await cache.getLastKnown(missing())) {
        const age = now().getTime() - Date.parse(rate.fetchedAt);

        if (rate.provider === "monobank" && age <= MONOBANK_STALE_MAX_MS) {
          found.set(code, { ...rate, stale: true });
        }
      }
    }

    if (missing().length > 0) {
      for (const [code, rate] of await cache.getFresh("nbu", missing())) found.set(code, rate);
    }

    if (missing().length > 0) {
      try {
        const date = kyivDate(now());
        const rates = await once(`nbu-current:${date}`, () => historical.fetchRates(date));
        const fetchedAt = now().toISOString();

        const live: LiveRate[] = rates.map((rate) => ({
          currency: rate.currency,
          rate: rate.rate,
          provider: "nbu",
          effectiveAt: rate.effectiveAt.toISOString(),
          fetchedAt,
          stale: false,
        }));

        await cache.put(live);

        for (const rate of live) if (wanted.includes(rate.currency)) found.set(rate.currency, rate);
      } catch (err) {
        providerFailed = true;

        logger.warn({ err: { message: (err as Error).message } }, "NBU current rates unavailable");
      }
    }

    // Both sources failed or lack the currency: the last known value, flagged stale.
    if (missing().length > 0 && providerFailed) {
      for (const [code, rate] of await cache.getLastKnown(missing())) {
        found.set(code, { ...rate, stale: true });
      }
    }

    const unavailable = missing().map((currency) => ({
      currency,
      reason: (providerFailed ? "provider_unavailable" : "not_published") as UnavailableReason,
    }));

    return { rates: wanted.flatMap((code) => found.get(code) ?? []), unavailable };
  }

  return {
    ensureDay,
    getHistorical,
    getLive,

    /** Live rates of every currency the live source quotes. */
    getAllLive: () => getLive(LIVE_CURRENCIES),

    /**
     * Converts settlement amounts to `target` at the NBU rates of each
     * transaction's own Kyiv day, both legs from the same day. A transaction
     * whose day or currency has no rate gets the "rate_unavailable" marker;
     * no other day's rate is ever used instead.
     */
    async convertAtTransactionDates(
      items: { id: string; occurredAt: Date; amount: string; currency: string }[],
      target: string,
    ): Promise<Map<string, HistoricalConversion>> {
      const output = new Map<string, HistoricalConversion>();
      const byDate = new Map<string, typeof items>();

      // Both loops over the items pause now and then, so a long range does not hold up other requests.
      const pace = createPacer();

      await forEachPaced(
        items,
        (item) => {
          if (item.currency === target) {
            output.set(item.id, {
              status: "ok",
              ...convertAmount({ amount: item.amount, from: target, to: target }),
              currency: target,
              rateDate: null,
            });

            return;
          }

          const date = kyivDate(item.occurredAt);

          const group = byDate.get(date);

          if (group) group.push(item);
          else byDate.set(date, [item]);
        },
        pace,
      );

      // What is already stored is read for all the days in one query.
      const stored = await repo.findByDates(
        [...byDate.keys()],
        needingRates([target, ...items.map((item) => item.currency)]),
      );

      const storedByDate = new Map<string, ExchangeRateRow[]>();

      for (const row of stored) {
        const day = storedByDate.get(row.rateDate);

        if (day) day.push(row);
        else storedByDate.set(row.rateDate, [row]);
      }

      await mapLimited([...byDate.entries()], DATE_LOOKUP_CONCURRENCY, async ([date, group]) => {
        const wanted = needingRates([target, ...group.map((item) => item.currency)]);
        const rows = (storedByDate.get(date) ?? []).filter((row) => wanted.includes(row.currency));

        // Only a day with none of these rates stored goes the one-day way, which may fetch it.
        const rates =
          rows.length > 0
            ? storedResults(date, wanted, rows, false)
            : await getHistorical(date, wanted);

        const rateOf = (code: string) => {
          const result = rates.get(code);

          return result?.ok ? result.value.rate : undefined;
        };

        await forEachPaced(
          group,
          (item) => {
            const legs = [item.currency, target].filter((code) => code !== PIVOT_CURRENCY);
            const lacking = legs.filter((code) => !rates.get(code)?.ok);

            if (lacking.length > 0) {
              output.set(item.id, {
                status: "rate_unavailable",
                currency: target,
                reason: worstReason(
                  lacking.map((code) => {
                    const result = rates.get(code);

                    return result && !result.ok ? result.reason : "not_published";
                  }),
                ),
                missingCurrencies: lacking,
              });

              return;
            }

            const converted = convertAmount({
              amount: item.amount,
              from: item.currency,
              to: target,
              fromRate: rateOf(item.currency),
              toRate: rateOf(target),
            });

            output.set(item.id, { status: "ok", ...converted, currency: target, rateDate: date });
          },
          pace,
        );
      });

      return output;
    },

    /** Converts amounts at current rates: for "worth now" views such as wallet balances. */
    async convertAtCurrentRates(
      items: { id: string; amount: string; currency: string }[],
      target: string,
    ): Promise<Map<string, LiveConversion>> {
      const live = await getLive([target, ...items.map((item) => item.currency)]);
      const rates = new Map(live.rates.map((rate) => [rate.currency, rate]));
      const reasons = new Map(live.unavailable.map((entry) => [entry.currency, entry.reason]));
      const output = new Map<string, LiveConversion>();

      for (const item of items) {
        const legs = [item.currency, target].filter(
          (code) => code !== PIVOT_CURRENCY && item.currency !== target,
        );

        const lacking = legs.filter((code) => !rates.has(code));

        if (lacking.length > 0) {
          output.set(item.id, {
            status: "rate_unavailable",
            currency: target,
            reason: worstReason(lacking.map((code) => reasons.get(code) ?? "not_published")),
            missingCurrencies: lacking,
          });

          continue;
        }

        const used = legs.flatMap((code) => rates.get(code) ?? []);

        try {
          const converted = convertAmount({
            amount: item.amount,
            from: item.currency,
            to: target,
            fromRate: rates.get(item.currency)?.rate,
            toRate: rates.get(target)?.rate,
          });

          const oldest = used.map((rate) => rate.fetchedAt).toSorted()[0] ?? null;

          output.set(item.id, {
            status: "ok",
            ...converted,
            currency: target,
            providers: [...new Set(used.map((rate) => rate.provider))],
            asOf: oldest,
            stale: used.some((rate) => rate.stale),
          });
        } catch (err) {
          if (!(err instanceof MissingRateError)) throw err;

          output.set(item.id, {
            status: "rate_unavailable",
            currency: target,
            reason: "not_published",
            missingCurrencies: [err.currency],
          });
        }
      }

      return output;
    },
  };
}

export type RatesService = ReturnType<typeof createRatesService>;

/** "41.250000000000" to "41.25", "1.000000000000" to "1". */
function stripZeros(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}
