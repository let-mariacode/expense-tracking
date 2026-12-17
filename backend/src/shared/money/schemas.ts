import { z } from "zod";

import { currencyCodeSchema } from "../validation/currency.js";

import { getMinorUnits, isSupportedCurrency } from "./currencies.js";
import { Decimal } from "./decimal.js";
import { fitsMoneyColumn, isDecimalString, MAX_DECIMAL_STRING_LENGTH } from "./money.js";

export const decimalStringSchema = z
  .string()
  .max(MAX_DECIMAL_STRING_LENGTH)
  .refine(isDecimalString, { message: 'Must be a decimal string such as "-12.50"', abort: true })
  .describe("Decimal number as a string");

export const moneyAmountSchema = decimalStringSchema
  .refine(
    (value) => fitsMoneyColumn(new Decimal(value)),
    "Must have at most 2 decimal places and an absolute value below 1000000000000",
  )
  .describe("Money amount as a decimal string, at most 2 decimal places");

export const moneySchema = z
  .object({ amount: moneyAmountSchema, currency: currencyCodeSchema })
  .superRefine((value, ctx) => {
    if (!isDecimalString(value.amount) || !isSupportedCurrency(value.currency)) return;

    const digits = getMinorUnits(value.currency);

    if (new Decimal(value.amount).decimalPlaces() > digits) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: `${value.currency} amounts allow at most ${digits} decimal places`,
      });
    }
  });

export type MoneyInput = z.infer<typeof moneySchema>;
