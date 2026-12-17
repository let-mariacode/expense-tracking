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

export const MAX_SUPPORTED_MINOR_UNITS = 2;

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

export const SUPPORTED_CURRENCIES: readonly string[] = [...MINOR_UNITS.keys()]
  .filter(isSupportedCurrency)
  .toSorted();

export class UnsupportedCurrencyError extends Error {
  constructor(readonly currency: string) {
    super(`Unsupported currency: ${currency}`);

    this.name = "UnsupportedCurrencyError";
  }
}

export function getMinorUnits(code: string): number {
  const digits = MINOR_UNITS.get(code);

  if (digits === undefined || digits > MAX_SUPPORTED_MINOR_UNITS) {
    throw new UnsupportedCurrencyError(code);
  }

  return digits;
}
