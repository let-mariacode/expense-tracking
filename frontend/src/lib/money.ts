import { Decimal as DecimalJs } from "decimal.js";

/**
 * Money on the client: decimal strings in, strings out. Amounts are never
 * turned into JavaScript numbers. Same configuration as the backend's
 * shared/money (34 significant digits, banker's rounding: half to even).
 */
const Decimal = DecimalJs.clone({
  precision: 34,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -9e15,
  toExpPos: 9e15,
});

type Decimal = DecimalJs;

/** Same canonical form the API sends: optional minus, no exponent, no leading zeros. */
const DECIMAL_STRING = /^-?(0|[1-9]\d*)(\.\d+)?$/;

export function isDecimalString(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && DECIMAL_STRING.test(value);
}

function parse(value: string): Decimal {
  if (!isDecimalString(value)) throw new Error("Invalid decimal string");

  return new Decimal(value);
}

/** Digits the locale data shows for a currency (for example 2 for UAH, 0 for JPY). */
function displayDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

export interface FormatMoneyOptions {
  /** BCP 47 locale; defaults to the browser's. */
  locale?: string;
  /** Show "+" for positive amounts, for income. */
  signDisplay?: "auto" | "always" | "exceptZero";
}

/**
 * Formats an amount for display, for example ("-1234.5", "UAH", "en") ->
 * "-UAH 1,234.50". Exact for any number of digits: the decimal string is
 * passed to Intl.NumberFormat as a string, never as a number. Decimals present
 * in the data are never hidden by rounding for display.
 */
export function formatMoney(
  amount: string,
  currency: string,
  options: FormatMoneyOptions = {},
): string {
  const value = parse(amount);
  const digits = Math.max(displayDigits(currency), value.decimalPlaces());

  const formatter = new Intl.NumberFormat(options.locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: options.signDisplay ?? "auto",
  });

  // A string argument is formatted as an exact decimal (ECMA-402 NumberFormat v3).
  return formatter.format(normalizeZero(value).toFixed(digits) as `${number}`);
}

/** Sum of decimal strings, as a decimal string. */
export function sumAmounts(amounts: readonly string[]): string {
  const total = amounts.reduce((sum, amount) => sum.plus(parse(amount)), new Decimal(0));

  return normalizeZero(total).toFixed();
}

/** -1, 0 or 1, comparing two decimal strings exactly. */
export function compareAmounts(a: string, b: string): -1 | 0 | 1 {
  return parse(a).comparedTo(parse(b)) as -1 | 0 | 1;
}

function normalizeZero(value: Decimal): Decimal {
  return value.isZero() ? new Decimal(0) : value;
}
