import { getMinorUnits } from "./currencies.js";
import { Decimal, MONEY_ROUNDING } from "./decimal.js";

export const MONEY_PRECISION = 14;

export const MONEY_SCALE = 2;

export const MAX_MONEY_ABS = new Decimal("999999999999.99");

export const MAX_DECIMAL_STRING_LENGTH = 64;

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

export function parseDecimal(value: string): Decimal {
  if (!isDecimalString(value)) throw new InvalidDecimalError();

  return new Decimal(value);
}

export function serializeDecimal(value: Decimal): string {
  assertFinite(value);

  return value.isZero() ? "0" : value.toFixed();
}

export function roundMoney(value: Decimal, currency: string): Decimal {
  assertFinite(value);

  const rounded = value.toDecimalPlaces(getMinorUnits(currency), MONEY_ROUNDING);

  return rounded.isZero() ? new Decimal(0) : rounded;
}

export function hasValidMinorUnits(value: Decimal, currency: string): boolean {
  return value.decimalPlaces() <= getMinorUnits(currency);
}

export function fitsMoneyColumn(value: Decimal): boolean {
  return value.isFinite() && value.decimalPlaces() <= MONEY_SCALE && value.abs().lte(MAX_MONEY_ABS);
}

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
