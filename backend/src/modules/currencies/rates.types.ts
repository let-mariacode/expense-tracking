export const PIVOT_CURRENCY = "UAH";

export type RateProviderName = "nbu" | "monobank";

export interface ProviderRate {
  currency: string;
  rate: string;
  effectiveAt: Date;
}

export class RateProviderError extends Error {
  constructor(
    readonly provider: RateProviderName,
    message: string,
  ) {
    super(message);

    this.name = "RateProviderError";
  }
}

export interface HistoricalRateProvider {
  readonly name: "nbu";

  fetchRates(date: string): Promise<ProviderRate[]>;
}

export interface CurrentRateProvider {
  readonly name: "monobank";

  fetchCurrentRates(): Promise<ProviderRate[]>;
}

export type UnavailableReason = "not_published" | "provider_unavailable";

export interface HistoricalRate {
  id: string;
  currency: string;
  rate: string;
  provider: "nbu";
  date: string;
  effectiveDate: string;
}

export interface LiveRate {
  currency: string;
  rate: string;
  provider: RateProviderName;
  effectiveAt: string;
  fetchedAt: string;
  stale: boolean;
}

export type RateResult<T> = { ok: true; value: T } | { ok: false; reason: UnavailableReason };

export interface RateLogger {
  warn(fields: object, message: string): void;
}
