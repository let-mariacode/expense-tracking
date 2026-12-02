import { vi } from "vitest";
import type { RateStore } from "../modules/currencies/rate-cache.js";
import {
  RateProviderError,
  type CurrentRateProvider,
  type HistoricalRateProvider,
  type ProviderRate,
} from "../modules/currencies/rates.types.js";

export function memoryRateStore() {
  const data = new Map<string, string>();

  const store: RateStore = {
    mget: async (keys) => keys.map((key) => data.get(key) ?? null),

    async setMany(entries) {
      for (const entry of entries) data.set(entry.key, entry.value);
    },
  };

  return { store, data };
}

export const rate = (currency: string, value: string, day = "2026-11-30"): ProviderRate => ({
  currency,
  rate: value,
  effectiveAt: new Date(`${day}T00:00:00Z`),
});

/** NBU fake: answers per date from a table; a missing date is "nothing published". */
export function fakeNbu(table: Record<string, ProviderRate[]> = {}) {
  const state = { down: false, table };

  const fetchRates = vi.fn<(date: string) => Promise<ProviderRate[]>>(async (date) => {
    if (state.down) throw new RateProviderError("nbu", "NBU is down");

    return state.table[date] ?? [];
  });

  const provider: HistoricalRateProvider = { name: "nbu", fetchRates };

  return { provider, fetchRates, state };
}

export function fakeMonobank(rates: ProviderRate[] = []) {
  const state = { down: false, rates };

  const fetchCurrentRates = vi.fn<() => Promise<ProviderRate[]>>(async () => {
    if (state.down) throw new RateProviderError("monobank", "Monobank is down");

    return state.rates;
  });

  const provider: CurrentRateProvider = { name: "monobank", fetchCurrentRates };

  return { provider, fetchCurrentRates, state };
}
