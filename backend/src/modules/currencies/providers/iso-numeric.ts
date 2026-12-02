/**
 * ISO 4217 numeric codes of the currencies Monobank quotes against UAH.
 * Codes not listed here are ignored (a rate for an unknown code is never used).
 */
export const NUMERIC_TO_ALPHA: ReadonlyMap<number, string> = new Map([
  [36, "AUD"],
  [124, "CAD"],
  [156, "CNY"],
  [203, "CZK"],
  [208, "DKK"],
  [348, "HUF"],
  [356, "INR"],
  [376, "ILS"],
  [392, "JPY"],
  [398, "KZT"],
  [498, "MDL"],
  [578, "NOK"],
  [752, "SEK"],
  [756, "CHF"],
  [784, "AED"],
  [826, "GBP"],
  [840, "USD"],
  [946, "RON"],
  [949, "TRY"],
  [975, "BGN"],
  [978, "EUR"],
  [981, "GEL"],
  [985, "PLN"],
]);

export const UAH_NUMERIC = 980;
