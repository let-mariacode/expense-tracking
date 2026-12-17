import { Decimal } from "../../shared/money/decimal.js";

import type { ProviderRate } from "./rates.types.js";

export const MAX_RATE_JUMP = 0.3;

export interface RateJump {
  currency: string;
  rate: string;
  neighbourRate: string;
  neighbourDate: string;
  change: string;
}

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
