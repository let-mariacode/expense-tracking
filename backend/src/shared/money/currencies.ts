/**
 * ISO 4217 minor units (the "exponent": digits after the decimal point) for
 * current circulating currencies. Snapshot of ISO 4217 List One, reviewed
 * 2026-11-30. Fund codes (BOV, CHE, CLF, MXV, USN, UYI, UYW, ...), precious
 * metals, SDR and test codes are left out because no wallet is denominated
 * in them. Withdrawn codes are left out, except BGN (replaced by EUR on
 * 2026-01-01), which can still appear in older statements.
 *
 * The runtime's Intl data is not used for this: CLDR "digits" differ from
 * ISO 4217 for several currencies (for example HUF, IDR and COP are 2 in ISO
 * but 0 in CLDR).
 */
const ZERO_DIGIT_CURRENCIES = [
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "ISK",
  "JPY",
  "KMF",
  "KRW",
  "PYG",
  "RWF",
  "UGX",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF",
] as const;

const THREE_DIGIT_CURRENCIES = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"] as const;

const TWO_DIGIT_CURRENCIES = [
  "AED",
  "AFN",
  "ALL",
  "AMD",
  "AOA",
  "ARS",
  "AUD",
  "AWG",
  "AZN",
  "BAM",
  "BBD",
  "BDT",
  "BGN",
  "BMD",
  "BND",
  "BOB",
  "BRL",
  "BSD",
  "BTN",
  "BWP",
  "BYN",
  "BZD",
  "CAD",
  "CDF",
  "CHF",
  "CNY",
  "COP",
  "CRC",
  "CUP",
  "CVE",
  "CZK",
  "DKK",
  "DOP",
  "DZD",
  "EGP",
  "ERN",
  "ETB",
  "EUR",
  "FJD",
  "FKP",
  "GBP",
  "GEL",
  "GHS",
  "GIP",
  "GMD",
  "GTQ",
  "GYD",
  "HKD",
  "HNL",
  "HTG",
  "HUF",
  "IDR",
  "ILS",
  "INR",
  "IRR",
  "JMD",
  "KES",
  "KGS",
  "KHR",
  "KPW",
  "KYD",
  "KZT",
  "LAK",
  "LBP",
  "LKR",
  "LRD",
  "LSL",
  "MAD",
  "MDL",
  "MGA",
  "MKD",
  "MMK",
  "MNT",
  "MOP",
  "MRU",
  "MUR",
  "MVR",
  "MWK",
  "MXN",
  "MYR",
  "MZN",
  "NAD",
  "NGN",
  "NIO",
  "NOK",
  "NPR",
  "NZD",
  "PAB",
  "PEN",
  "PGK",
  "PHP",
  "PKR",
  "PLN",
  "QAR",
  "RON",
  "RSD",
  "RUB",
  "SAR",
  "SBD",
  "SCR",
  "SDG",
  "SEK",
  "SGD",
  "SHP",
  "SLE",
  "SOS",
  "SRD",
  "SSP",
  "STN",
  "SVC",
  "SYP",
  "SZL",
  "THB",
  "TJS",
  "TMT",
  "TOP",
  "TRY",
  "TTD",
  "TWD",
  "TZS",
  "UAH",
  "USD",
  "UYU",
  "UZS",
  "VED",
  "VES",
  "WST",
  "XCD",
  "XCG",
  "YER",
  "ZAR",
  "ZMW",
  "ZWG",
] as const;

const MINOR_UNITS: ReadonlyMap<string, number> = new Map([
  ...ZERO_DIGIT_CURRENCIES.map((code) => [code, 0] as const),
  ...TWO_DIGIT_CURRENCIES.map((code) => [code, 2] as const),
  ...THREE_DIGIT_CURRENCIES.map((code) => [code, 3] as const),
]);

/**
 * Money columns are DECIMAL(14, 2) (decided 2026-11-30), so only currencies
 * whose minor units fit in two decimal places are supported.
 */
export const MAX_SUPPORTED_MINOR_UNITS = 2;

/** Minor units of a known ISO 4217 code, or undefined for an unknown code. */
export function getIsoMinorUnits(code: string): number | undefined {
  return MINOR_UNITS.get(code);
}

export function isKnownCurrency(code: string): boolean {
  return MINOR_UNITS.has(code);
}

export function isSupportedCurrency(code: string): boolean {
  const digits = MINOR_UNITS.get(code);

  return digits !== undefined && digits <= MAX_SUPPORTED_MINOR_UNITS;
}

/** Sorted list of supported currency codes. */
export const SUPPORTED_CURRENCIES: readonly string[] = [...MINOR_UNITS.keys()]
  .filter(isSupportedCurrency)
  .toSorted();

export class UnsupportedCurrencyError extends Error {
  constructor(readonly currency: string) {
    super(`Unsupported currency: ${currency}`);

    this.name = "UnsupportedCurrencyError";
  }
}

/** Minor units of a supported currency. Throws for unknown or unsupported codes. */
export function getMinorUnits(code: string): number {
  const digits = MINOR_UNITS.get(code);

  if (digits === undefined || digits > MAX_SUPPORTED_MINOR_UNITS) {
    throw new UnsupportedCurrencyError(code);
  }

  return digits;
}
