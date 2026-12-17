import { getMinorUnits } from "../../shared/money/currencies.js";
import { Decimal } from "../../shared/money/decimal.js";
import { roundMoney } from "../../shared/money/money.js";

import { PIVOT_CURRENCY } from "./rates.types.js";

export interface ConversionInput {
  amount: string;
  from: string;
  to: string;
  fromRate?: string | undefined;
  toRate?: string | undefined;
}

export interface ConversionResult {
  amount: string;
  rate: string;
}

export class MissingRateError extends Error {
  constructor(readonly currency: string) {
    super(`No rate for ${currency}`);

    this.name = "MissingRateError";
  }
}

function legRate(currency: string, rate: string | undefined): Decimal {
  if (currency === PIVOT_CURRENCY) return new Decimal(1);

  if (rate === undefined) throw new MissingRateError(currency);

  const value = new Decimal(rate);

  if (!value.isFinite() || value.lte(0)) throw new MissingRateError(currency);

  return value;
}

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
