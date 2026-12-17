import { z } from "zod";

import { isSupportedCurrency } from "../../../shared/money/currencies.js";
import { Decimal } from "../../../shared/money/decimal.js";
import {
  PIVOT_CURRENCY,
  RateProviderError,
  type HistoricalRateProvider,
  type ProviderRate,
} from "../rates.types.js";

export const NBU_EXCHANGE_URL = "https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange";

const responseSchema = z.array(
  z.object({
    cc: z.string(),
    rate: z.number(),
    exchangedate: z.string().regex(/^\d{2}\.\d{2}\.\d{4}$/),
  }),
);

export interface NbuProviderOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const compact = (date: string) => date.replaceAll("-", "");

const isoDate = (value: string) =>
  `${value.slice(6, 10)}-${value.slice(3, 5)}-${value.slice(0, 2)}`;

export function createNbuProvider(options: NbuProviderOptions = {}): HistoricalRateProvider {
  const baseUrl = options.baseUrl ?? NBU_EXCHANGE_URL;
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8_000;

  return {
    name: "nbu",

    async fetchRates(date) {
      const url = `${baseUrl}?date=${compact(date)}&json`;

      let body: unknown;

      try {
        const response = await doFetch(url, { signal: AbortSignal.timeout(timeoutMs) });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        body = await response.json();
      } catch (err) {
        throw new RateProviderError("nbu", `NBU request failed: ${(err as Error).message}`);
      }

      const parsed = responseSchema.safeParse(body);

      if (!parsed.success)
        throw new RateProviderError("nbu", "NBU answered with an unexpected format");

      const rates = new Map<string, ProviderRate>();

      for (const item of parsed.data) {
        const rate = new Decimal(String(item.rate));

        if (item.cc === PIVOT_CURRENCY || !isSupportedCurrency(item.cc)) continue;

        if (!rate.isFinite() || rate.lte(0) || rates.has(item.cc)) continue;

        const effective = isoDate(item.exchangedate);

        rates.set(item.cc, {
          currency: item.cc,
          rate: rate.toFixed(),
          effectiveAt: new Date(`${effective}T00:00:00Z`),
        });
      }

      return [...rates.values()];
    },
  };
}
