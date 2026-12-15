import { Decimal } from "../../shared/money/decimal.js";
import type { ProviderRate } from "./rates.types.js";

/** An official rate that moves more than this between two stored days deserves a look. */
export const MAX_RATE_JUMP = 0.3;

export interface RateJump {
  currency: string;
  rate: string;
  neighbourRate: string;
  neighbourDate: string;
  /** Relative change, e.g. "0.45" for 45%. */
  change: string;
}

/**
 * Rates that differ from the stored rate of the nearest other day by more
 * than `MAX_RATE_JUMP`. Real shocks happen (the hryvnia lost a quarter of its
 * value in one day in July 2022), so a jump is reported, never refused:
 * refusing a true rate would leave every conversion of that day without one.
 */
export function findRateJumps(
  rates: readonly ProviderRate[],
  neighbours: ReadonlyMap<string, { rate: string; date: string }>,
  limit = MAX_RATE_JUMP,
): RateJump[] {
  return rates.flatMap((item) => {
    const neighbour = neighbours.get(item.currency);

    if (!neighbour) return [];

    const base = new Decimal(neighbour.rate);

    if (base.lte(0)) return [];

    const change = new Decimal(item.rate).sub(base).abs().div(base);

    return change.gt(limit)
      ? [
          {
            currency: item.currency,
            rate: item.rate,
            neighbourRate: neighbour.rate,
            neighbourDate: neighbour.date,
            change: change.toDecimalPlaces(4).toFixed(),
          },
        ]
      : [];
  });
}
