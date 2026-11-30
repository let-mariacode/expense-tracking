import { z } from "zod";

/**
 * ISO 4217 codes known to the runtime ICU data. The product has not yet
 * defined a narrower "supported currencies" list; see docs/auth.md.
 */
const isoCurrencies: ReadonlySet<string> = new Set(Intl.supportedValuesOf("currency"));

export const DEFAULT_BASE_CURRENCY = "UAH";

export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, "Must be an uppercase ISO 4217 currency code")
  .refine((code) => isoCurrencies.has(code), "Unknown ISO 4217 currency code");
