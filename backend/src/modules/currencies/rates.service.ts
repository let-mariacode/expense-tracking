import type { Database } from "../../infrastructure/database/client.js";
import type { ExchangeRateRow } from "../../infrastructure/database/schema/index.js";
import { createPacer, forEachPaced } from "../../shared/async/pacer.js";
import { isSupportedCurrency } from "../../shared/money/currencies.js";

import { convertAmount, MissingRateError } from "./conversion.js";
import { createExchangeRatesRepository, kyivDate } from "./exchange-rates.repository.js";
import { NUMERIC_TO_ALPHA } from "./providers/iso-numeric.js";
import type { RateCache } from "./rate-cache.js";
import { findRateJumps } from "./rate-sanity.js";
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

export const MONOBANK_COOLDOWN_MS = 60 * 1000;

export const MONOBANK_STALE_MAX_MS = 2 * 60 * 60 * 1000;

export interface RatesServiceDeps {
  db: Database;
  historical: HistoricalRateProvider;
  current: CurrentRateProvider;
  cache: RateCache;
  logger: RateLogger;
  now?: () => Date;
  /**
   * Hands days to a background job. With it, one conversion asks the NBU for at most
   * MAX_INLINE_DATES days and leaves the rest to the job.
   */
  requestBackfill?: ((dates: string[]) => Promise<void>) | undefined;
}

export const MAX_INLINE_DATES = 31;

export type HistoricalConversion =
  | {
      status: "ok";
      amount: string;
      currency: string;
      rate: string;
      rateDate: string | null;
    }
  | {
      status: "rate_unavailable";
      currency: string;
      reason: UnavailableReason;
      missingCurrencies: string[];
    };

export type LiveConversion =
  | {
      status: "ok";
      amount: string;
      currency: string;
      rate: string;
      providers: string[];
      asOf: string | null;
      stale: boolean;
    }
  | {
      status: "rate_unavailable";
      currency: string;
      reason: UnavailableReason;
      missingCurrencies: string[];
    };

const LIVE_CURRENCIES = [...NUMERIC_TO_ALPHA.values()].filter(isSupportedCurrency);

const DATE_LOOKUP_CONCURRENCY = 4;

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

const needingRates = (codes: readonly string[]) =>
  [...new Set(codes)].filter((code) => code !== PIVOT_CURRENCY);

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

  let monobankRetryAt = 0;

  const inFlight = new Map<string, Promise<unknown>>();

  function once<T>(key: string, run: () => Promise<T>): Promise<T> {
    const running = inFlight.get(key) as Promise<T> | undefined;

    if (running) return running;

    const promise = run().finally(() => inFlight.delete(key));

    inFlight.set(key, promise);

    return promise;
  }

  async function ensureDay(date: string): Promise<boolean> {
    // There is no official rate for a day that has not come.
    if (date > kyivDate(now())) return false;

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

    getAllLive: () => getLive(LIVE_CURRENCIES),

    async convertAtTransactionDates(
      items: { id: string; occurredAt: Date; amount: string; currency: string }[],
      target: string,
    ): Promise<Map<string, HistoricalConversion>> {
      const output = new Map<string, HistoricalConversion>();
      const byDate = new Map<string, typeof items>();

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

      const deferred = new Set<string>();

      if (deps.requestBackfill) {
        const today = kyivDate(now());

        const unfetched = [...byDate.keys()]
          .filter((date) => date <= today && !storedByDate.has(date))
          .toSorted()
          .toReversed();

        for (const date of unfetched.slice(MAX_INLINE_DATES)) deferred.add(date);

        if (deferred.size > 0) {
          await deps.requestBackfill([...deferred]).catch((err: unknown) => {
            logger.warn({ err: { message: (err as Error).message } }, "Rate backfill not queued");
          });
        }
      }

      await mapLimited([...byDate.entries()], DATE_LOOKUP_CONCURRENCY, async ([date, group]) => {
        const wanted = needingRates([target, ...group.map((item) => item.currency)]);
        const rows = (storedByDate.get(date) ?? []).filter((row) => wanted.includes(row.currency));

        const rates =
          rows.length > 0
            ? storedResults(date, wanted, rows, false)
            : deferred.has(date)
              ? storedResults(date, wanted, [], true)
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

function stripZeros(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}
