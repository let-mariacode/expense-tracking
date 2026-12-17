import { Decimal as DecimalJs } from "decimal.js";

export const Decimal = DecimalJs.clone({
  precision: 34,
  rounding: DecimalJs.ROUND_HALF_EVEN,
  toExpNeg: -9e15,
  toExpPos: 9e15,
  crypto: false,
});

export type Decimal = DecimalJs;

export const MONEY_ROUNDING = DecimalJs.ROUND_HALF_EVEN;
