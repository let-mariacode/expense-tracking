/** Every rate is "UAH per 1 unit of the currency". UAH is the pivot of all conversions. */
export const PIVOT_CURRENCY = "UAH";

export type RateProviderName = "nbu" | "monobank";

/** One currency's rate as a provider reported it. */
export interface ProviderRate {
  currency: string;
  /** UAH per 1 unit, as a decimal string. */
  rate: string;
  /** When the provider says the rate was set or is valid for. */
  effectiveAt: Date;
}

/** A provider could not be reached or answered with something unusable. Retrying may help. */
export class RateProviderError extends Error {
  constructor(
    readonly provider: RateProviderName,
    message: string,
  ) {
    super(message);

    this.name = "RateProviderError";
  }
}

/** Official rates for one calendar date (NBU). An empty list means nothing is published for it. */
export interface HistoricalRateProvider {
  readonly name: "nbu";

  /** `date` is YYYY-MM-DD. */
  fetchRates(date: string): Promise<ProviderRate[]>;
}

/** Current card rates (Monobank). */
export interface CurrentRateProvider {
  readonly name: "monobank";

  fetchCurrentRates(): Promise<ProviderRate[]>;
}

export type UnavailableReason =
  /** The provider answered, but publishes no rate for this currency or date. */
  | "not_published"
  /** The provider could not be reached and nothing usable is stored or cached. */
  | "provider_unavailable";

export interface HistoricalRate {
  id: string;
  currency: string;
  rate: string;
  provider: "nbu";
  /** The requested YYYY-MM-DD. */
  date: string;
  /** The date the provider reported the rate for. */
  effectiveDate: string;
}

export interface LiveRate {
  currency: string;
  rate: string;
  provider: RateProviderName;
  effectiveAt: string;
  fetchedAt: string;
  /** True when the provider could not be reached and this is the last known value. */
  stale: boolean;
}

export type RateResult<T> = { ok: true; value: T } | { ok: false; reason: UnavailableReason };

/** The part of a logger these modules use; both pino and Fastify's logger fit. */
export interface RateLogger {
  warn(fields: object, message: string): void;
}
