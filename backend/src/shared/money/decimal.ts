import { Decimal as DecimalJs } from "decimal.js";

/**
 * The one place where decimal arithmetic is configured. Import `Decimal`
 * from `shared/money`, never from `decimal.js` directly, so every
 * calculation uses the same precision and rounding. See
 * docs/phase-0-foundations.md (Money).
 *
 * - precision: 34 significant digits (the IEEE 754 decimal128 precision).
 *   A DECIMAL(14, 2) amount has at most 14 digits, so sums and products with
 *   exchange rates stay exact; only divisions are rounded, and only at the
 *   34th digit.
 * - rounding: ROUND_HALF_EVEN, banker's rounding (decided by Nick on
 *   2026-11-30): a tie goes to the even neighbour (1.005 -> 1.00,
 *   1.015 -> 1.02, -1.025 -> -1.02), so rounding many amounts does not drift
 *   in one direction. Used for intermediate results and for rounding to a
 *   currency's minor units (see MONEY_ROUNDING).
 * - toExpNeg / toExpPos: never switch to exponential notation in toString(),
 *   so a decimal string can always be stored or sent as is.
 */
export const Decimal = DecimalJs.clone({
  precision: 34,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -9e15,
  toExpPos: 9e15,
  crypto: false,
});

export type Decimal = DecimalJs;

/** Rounding mode used when an amount is rounded to a currency's minor units. */
export const MONEY_ROUNDING = DecimalJs.ROUND_HALF_EVEN;
