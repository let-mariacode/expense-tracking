import { getMinorUnits } from "./currencies.js";
import { Decimal, MONEY_ROUNDING } from "./decimal.js";

/** Money columns are DECIMAL(MONEY_PRECISION, MONEY_SCALE) (decided 2026-11-30). */
export const MONEY_PRECISION = 14;

export const MONEY_SCALE = 2;

/** Largest absolute value a DECIMAL(14, 2) column can hold. */
export const MAX_MONEY_ABS = new Decimal("999999999999.99");

/** Longest decimal string accepted as input; bounds parsing work on hostile input. */
export const MAX_DECIMAL_STRING_LENGTH = 64;

/**
 * Canonical decimal string: optional minus, no leading zeros, optional
 * fraction. No plus sign, exponent, whitespace, thousands separators,
 * `NaN`, `Infinity` or hex, all of which `decimal.js` itself would accept.
 */
const DECIMAL_STRING = /^-?(0|[1-9]\d*)(\.\d+)?$/;

export class InvalidDecimalError extends Error {
  constructor(message = "Invalid decimal string") {
    super(message);

    this.name = "InvalidDecimalError";
  }
}

export class MoneyPrecisionError extends Error {
  constructor(message: string) {
    super(message);

    this.name = "MoneyPrecisionError";
  }
}

export function isDecimalString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_DECIMAL_STRING_LENGTH &&
    DECIMAL_STRING.test(value)
  );
}

/**
 * Parses a canonical decimal string. Only strings are accepted: a JavaScript
 * number may already have lost precision before it got here.
 */
export function parseDecimal(value: string): Decimal {
  if (!isDecimalString(value)) throw new InvalidDecimalError();

  return new Decimal(value);
}

/** Plain decimal string (never exponential), with negative zero written as "0". */
export function serializeDecimal(value: Decimal): string {
  assertFinite(value);

  return value.isZero() ? "0" : value.toFixed();
}

/** Rounds to the currency's minor units with MONEY_ROUNDING (half to even). */
export function roundMoney(value: Decimal, currency: string): Decimal {
  assertFinite(value);

  const rounded = value.toDecimalPlaces(getMinorUnits(currency), MONEY_ROUNDING);

  return rounded.isZero() ? new Decimal(0) : rounded;
}

/** True when the value has no more decimal places than the currency allows. */
export function hasValidMinorUnits(value: Decimal, currency: string): boolean {
  return value.decimalPlaces() <= getMinorUnits(currency);
}

/** True when the value fits a DECIMAL(14, 2) money column. */
export function fitsMoneyColumn(value: Decimal): boolean {
  return value.isFinite() && value.decimalPlaces() <= MONEY_SCALE && value.abs().lte(MAX_MONEY_ABS);
}

/**
 * Serializes an amount with exactly the currency's minor units ("12.50" for
 * UAH, "1200" for JPY). It never rounds: an amount with more decimals than
 * the currency allows, or one that does not fit the money column, throws.
 * Call roundMoney first when rounding is intended.
 */
export function serializeMoney(value: Decimal, currency: string): string {
  assertFinite(value);

  const digits = getMinorUnits(currency);

  if (value.decimalPlaces() > digits) {
    throw new MoneyPrecisionError(`Amount has more than ${digits} decimal places for ${currency}`);
  }

  if (!fitsMoneyColumn(value)) {
    throw new MoneyPrecisionError("Amount is outside the supported range");
  }

  return value.isZero() ? new Decimal(0).toFixed(digits) : value.toFixed(digits);
}

function assertFinite(value: Decimal): void {
  if (!value.isFinite()) throw new InvalidDecimalError("Decimal value is not finite");
}
