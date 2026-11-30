import { z } from "zod";
import { isKnownCurrency, isSupportedCurrency } from "../money/currencies.js";

export const DEFAULT_BASE_CURRENCY = "UAH";

/**
 * A supported ISO 4217 code: a current currency whose minor units fit the
 * DECIMAL(14, 2) money columns (0 or 2 decimal places). Currencies with 3
 * decimal places (KWD, BHD, ...) are rejected. See shared/money/currencies.ts.
 */
export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, { message: "Must be an uppercase ISO 4217 currency code", abort: true })
  .refine(isKnownCurrency, { message: "Unknown ISO 4217 currency code", abort: true })
  .refine(isSupportedCurrency, "Currencies with more than 2 decimal places are not supported")
  .describe("ISO 4217 currency code with 0 or 2 minor units");
