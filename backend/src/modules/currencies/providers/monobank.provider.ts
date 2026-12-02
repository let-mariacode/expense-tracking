import { z } from "zod";
import { isSupportedCurrency } from "../../../shared/money/currencies.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { RateProviderError, type CurrentRateProvider, type ProviderRate } from "../rates.types.js";
import { NUMERIC_TO_ALPHA, UAH_NUMERIC } from "./iso-numeric.js";

export const MONOBANK_CURRENCY_URL = "https://api.monobank.ua/bank/currency";

const responseSchema = z.array(
  z.object({
    currencyCodeA: z.number().int(),
    currencyCodeB: z.number().int(),
    // Unix seconds.
    date: z.number().int(),
    rateBuy: z.number().optional(),
    rateSell: z.number().optional(),
    rateCross: z.number().optional(),
  }),
);

export interface MonobankProviderOptions {
  url?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Adapter for Monobank's public card-rate endpoint. Only pairs quoted against
 * UAH are used. A pair with buy and sell rates is valued at their midpoint
 * (the plain average, not rounded); a pair with only a cross rate uses it.
 * Monobank answers 429 when asked more than once every 5 seconds: that is a
 * RateProviderError like any other failure, and the Redis cache is what keeps
 * the call rate low.
 */
export function createMonobankProvider(options: MonobankProviderOptions = {}): CurrentRateProvider {
  const url = options.url ?? MONOBANK_CURRENCY_URL;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;

  return {
    name: "monobank",

    async fetchCurrentRates() {
      let body: unknown;

      try {
        const response = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        body = await response.json();
      } catch (err) {
        throw new RateProviderError(
          "monobank",
          `Monobank request failed: ${(err as Error).message}`,
        );
      }

      const parsed = responseSchema.safeParse(body);

      if (!parsed.success) {
        throw new RateProviderError("monobank", "Monobank answered with an unexpected format");
      }

      const rates = new Map<string, ProviderRate>();

      for (const item of parsed.data) {
        if (item.currencyCodeB !== UAH_NUMERIC) continue;

        const currency = NUMERIC_TO_ALPHA.get(item.currencyCodeA);

        if (!currency || !isSupportedCurrency(currency) || rates.has(currency)) continue;

        const rate =
          item.rateBuy !== undefined && item.rateSell !== undefined
            ? new Decimal(String(item.rateBuy)).add(String(item.rateSell)).div(2)
            : item.rateCross !== undefined
              ? new Decimal(String(item.rateCross))
              : undefined;

        if (!rate || !rate.isFinite() || rate.lte(0)) continue;

        rates.set(currency, {
          currency,
          rate: rate.toFixed(),
          effectiveAt: new Date(item.date * 1000),
        });
      }

      return [...rates.values()];
    },
  };
}
