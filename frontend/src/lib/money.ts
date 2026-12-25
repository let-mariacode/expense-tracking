import { Decimal as DecimalJs } from "decimal.js";

const Decimal = DecimalJs.clone({
  precision: 34,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -9e15,
  toExpPos: 9e15,
});

type Decimal = DecimalJs;

const DECIMAL_STRING = /^-?(0|[1-9]\d*)(\.\d+)?$/;

export function isDecimalString(value: unknown): value is string {
  return typeof value === "string" && value.length <= 64 && DECIMAL_STRING.test(value);
}

function parse(value: string): Decimal {
  if (!isDecimalString(value)) throw new Error("Invalid decimal string");

  return new Decimal(value);
}

function displayDigits(currency: string): number {
  return (
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits ?? 2
  );
}

export interface FormatMoneyOptions {
  locale?: string;
  signDisplay?: "auto" | "always" | "exceptZero";
  trimWhole?: boolean;
}

const SYMBOLS: Record<string, string> = { UAH: "₴", USD: "$", EUR: "€" };

const MINUS = "−";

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

  return ukrainian && currency === "UAH"
    ? `${sign}${number} ${symbol}`
    : `${sign}${symbol}${number}`;
}

export function sumAmounts(amounts: readonly string[]): string {
  const total = amounts.reduce((sum, amount) => sum.plus(parse(amount)), new Decimal(0));

  return normalizeZero(total).toFixed();
}

export function compareAmounts(a: string, b: string): -1 | 0 | 1 {
  return parse(a).comparedTo(parse(b)) as -1 | 0 | 1;
}

function normalizeZero(value: Decimal): Decimal {
  return value.isZero() ? new Decimal(0) : value;
}

export function subtractAmounts(a: string, b: string): string {
  return normalizeZero(parse(a).minus(parse(b))).toFixed();
}

export function divideAmount(amount: string, count: number, digits = 2): string {
  if (count <= 0) throw new Error("Cannot divide by zero or less");

  return normalizeZero(parse(amount).dividedBy(count).toDecimalPlaces(digits)).toFixed();
}

export function percentOf(part: string, whole: string): string | null {
  const total = parse(whole);

  if (total.isZero()) return null;

  return normalizeZero(parse(part).dividedBy(total).times(100).toDecimalPlaces(0)).toFixed();
}

export function percentChange(current: string, previous: string): string | null {
  const base = parse(previous);

  if (base.isZero()) return null;

  return normalizeZero(
    parse(current).minus(base).dividedBy(base.abs()).times(100).toDecimalPlaces(0),
  ).toFixed();
}

export function formatThousands(amount: string, currency: string, locale?: string): string {
  const value = parse(amount);

  const ukrainian = locale?.toLowerCase().startsWith("uk") === true;
  const symbol = SYMBOLS[currency] ?? currency;
  const sign = value.isNegative() && !value.isZero() ? MINUS : "";

  const abs = value.abs();

  // Under one unit, rounding to a whole number would read as no money at all.
  const small = abs.lt(1) && !abs.toDecimalPlaces(2).isZero();

  const shown = abs.lt(1000)
    ? abs.toDecimalPlaces(small ? 2 : 0).toFixed()
    : abs.dividedBy(1000).toDecimalPlaces(1).toFixed();

  const number = new Intl.NumberFormat(locale, {
    minimumFractionDigits: small ? 2 : 0,
    maximumFractionDigits: small ? 2 : 1,
  }).format(shown as never);

  const unit = abs.lt(1000) ? "" : ukrainian ? " тис." : "k";

  if (ukrainian && currency === "UAH") return `${sign}${number}${unit} ${symbol}`;

  if (ukrainian && SYMBOLS[currency]) return `${sign}${symbol}${number}${unit}`;

  if (ukrainian) return `${sign}${number}${unit} ${symbol}`;

  return SYMBOLS[currency]
    ? `${sign}${symbol}${number}${unit}`
    : `${sign}${number}${unit} ${currency}`;
}
