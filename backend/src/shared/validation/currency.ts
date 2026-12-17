import { z } from "zod";

import { isKnownCurrency, isSupportedCurrency } from "../money/currencies.js";

export const DEFAULT_BASE_CURRENCY = "UAH";

export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, { message: "Must be an uppercase ISO 4217 currency code", abort: true })
  .refine(isKnownCurrency, { message: "Unknown ISO 4217 currency code", abort: true })
  .refine(isSupportedCurrency, "Currencies with more than 2 decimal places are not supported")
  .describe("ISO 4217 currency code with 0 or 2 minor units");
