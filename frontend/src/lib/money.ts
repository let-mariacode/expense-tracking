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
  /** Drop the decimals of a whole amount ("+64 320 ₴"), for totals; rows keep them. */
  trimWhole?: boolean;
}

/** Symbols the design uses; every other currency is shown by its ISO code (or the locale's own form in English). */
const SYMBOLS: Record<string, string> = { UAH: "₴", USD: "$", EUR: "€" };

/** The real minus sign (U+2212), as in the design, not a hyphen. */
const MINUS = "−";

/**
 * Formats an amount for display. Ukrainian: "−842,50 ₴", "−$15,49", "€860,00",
 * "1 200,00 PLN". English: "−₴842.50", "−$15.49", "€860.00". The decimal string
 * is passed to Intl.NumberFormat as a string, never as a number, so any number
 * of digits is exact; decimals present in the data are never hidden by rounding.
 */
export function formatMoney(
  amount: string,
  currency: string,
  options: FormatMoneyOptions = {},
): string {
  const value = normalizeZero(parse(amount));
  const negative = value.isNegative() && !value.isZero();
  const absolute = value.abs();
  const baseDigits = Math.max(displayDigits(currency), value.decimalPlaces());
  const digits = options.trimWhole && absolute.isInteger() ? 0 : baseDigits;
  const locale = options.locale ?? new Intl.NumberFormat().resolvedOptions().locale;
  const ukrainian = locale.toLowerCase().startsWith("uk");
  const signDisplay = options.signDisplay ?? "auto";

  const sign = negative
    ? MINUS
    : signDisplay === "always" || (signDisplay === "exceptZero" && !value.isZero())
      ? "+"
      : "";

  const decimals = {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  };

  // A string argument is formatted as an exact decimal (ECMA-402 NumberFormat v3).
  const text = absolute.toFixed(digits) as `${number}`;
  const symbol = SYMBOLS[currency];

  if (symbol === undefined) {
    if (ukrainian) {
      return `${sign}${new Intl.NumberFormat(locale, decimals).format(text)} ${currency}`;
    }

    const formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      ...decimals,
    });

    return `${sign}${formatter.format(text)}`;
  }

  const number = new Intl.NumberFormat(locale, decimals).format(text);

  // In Ukrainian only the hryvnia follows the number; dollar and euro keep the symbol first.
  return ukrainian && currency === "UAH"
    ? `${sign}${number} ${symbol}`
    : `${sign}${symbol}${number}`;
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

/** `a - b` as a decimal string. */
export function subtractAmounts(a: string, b: string): string {
  return normalizeZero(parse(a).minus(parse(b))).toFixed();
}

/** `amount / count`, rounded to `digits` decimals (half to even), as a decimal string. */
export function divideAmount(amount: string, count: number, digits = 2): string {
  if (count <= 0) throw new Error("Cannot divide by zero or less");

  return normalizeZero(parse(amount).dividedBy(count).toDecimalPlaces(digits)).toFixed();
}

/** `part / whole` as a whole percentage string ("40"), or null when `whole` is zero. */
export function percentOf(part: string, whole: string): string | null {
  const total = parse(whole);

  if (total.isZero()) return null;

  return normalizeZero(parse(part).dividedBy(total).times(100).toDecimalPlaces(0)).toFixed();
}

/** How much `current` differs from `previous`, in whole percent ("-8"); null when `previous` is zero. */
export function percentChange(current: string, previous: string): string | null {
  const base = parse(previous);

  if (base.isZero()) return null;

  return normalizeZero(
    parse(current).minus(base).dividedBy(base.abs()).times(100).toDecimalPlaces(0),
  ).toFixed();
}

/**
 * A short amount for charts: "64,3 тис. ₴" in Ukrainian, "₴64.3k" in English
 * (thousands with one decimal). Amounts under a thousand keep their whole value.
 */
export function formatThousands(amount: string, currency: string, locale?: string): string {
  const value = parse(amount);
  const ukrainian = locale?.toLowerCase().startsWith("uk") === true;
  const symbol = SYMBOLS[currency] ?? currency;
  const sign = value.isNegative() && !value.isZero() ? MINUS : "";
  const abs = value.abs();
  const shown = abs.lt(1000)
    ? abs.toDecimalPlaces(0).toFixed()
    : abs.dividedBy(1000).toDecimalPlaces(1).toFixed();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(shown as never);
  const unit = abs.lt(1000) ? "" : ukrainian ? " тис." : "k";

  if (ukrainian && currency === "UAH") return `${sign}${number}${unit} ${symbol}`;
  if (ukrainian && SYMBOLS[currency]) return `${sign}${symbol}${number}${unit}`;
  if (ukrainian) return `${sign}${number}${unit} ${symbol}`;

  return SYMBOLS[currency]
    ? `${sign}${symbol}${number}${unit}`
    : `${sign}${number}${unit} ${currency}`;
}
