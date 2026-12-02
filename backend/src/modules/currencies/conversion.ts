import { getMinorUnits } from "../../shared/money/currencies.js";
import { Decimal } from "../../shared/money/decimal.js";
import { roundMoney } from "../../shared/money/money.js";
import { PIVOT_CURRENCY } from "./rates.types.js";

export interface ConversionInput {
  /** A decimal string, signed. */
  amount: string;
  from: string;
  to: string;
  /** UAH per 1 unit of `from`. Not needed (and ignored) when `from` is UAH. */
  fromRate?: string | undefined;
  /** UAH per 1 unit of `to`. Not needed (and ignored) when `to` is UAH. */
  toRate?: string | undefined;
}

export interface ConversionResult {
  /** Rounded once, to the minor units of the target currency. */
  amount: string;
  /** The effective rate: units of `to` per 1 unit of `from`, to 12 decimal places. For display only. */
  rate: string;
}

export class MissingRateError extends Error {
  constructor(readonly currency: string) {
    super(`No rate for ${currency}`);

    this.name = "MissingRateError";
  }
}

/** UAH per 1 unit of the currency; UAH itself is 1. */
function legRate(currency: string, rate: string | undefined): Decimal {
  if (currency === PIVOT_CURRENCY) return new Decimal(1);

  if (rate === undefined) throw new MissingRateError(currency);

  const value = new Decimal(rate);

  if (!value.isFinite() || value.lte(0)) throw new MissingRateError(currency);

  return value;
}

/**
 * Converts through UAH: `amount * fromRate / toRate`. Both legs must be rates
 * of the same kind and date (the caller's job). Multiplying before dividing and
 * rounding once at the end, to the target currency's minor units with the
 * central half-even rule, keeps repeating decimals from piling up rounding
 * errors. Converting a currency to itself is exact and needs no rate. Inverse
 * conversions (UAH to a currency) are the same formula with a leg of 1.
 *
 * The result is not range-checked against the DECIMAL(14, 2) column: it is
 * never stored, and a large amount in a weak currency can exceed it.
 */
export function convertAmount(input: ConversionInput): ConversionResult {
  const { amount, from, to } = input;

  if (from === to) {
    return { amount: new Decimal(amount).toFixed(getMinorUnits(to)), rate: "1" };
  }

  const fromRate = legRate(from, input.fromRate);
  const toRate = legRate(to, input.toRate);

  const converted = roundMoney(new Decimal(amount).mul(fromRate).div(toRate), to);

  return {
    amount: converted.toFixed(getMinorUnits(to)),
    rate: fromRate.div(toRate).toDecimalPlaces(12).toFixed(),
  };
}
