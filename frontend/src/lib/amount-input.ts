/**
 * Turns what a person typed into the API's canonical decimal string, or null
 * when it is not an amount. Accepts a decimal comma and spaces as digit
 * grouping ("1 234,50"). Works on the text only: no number conversion.
 */
export function parseAmountInput(
  input: string,
  options: { minorUnits: number; allowNegative?: boolean; allowZero?: boolean },
): string | null {
  const compact = input.replace(/\s/g, "").replace(",", ".");
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(compact);

  if (!match) return null;

  const [, sign = "", whole = "", fraction = ""] = match;
  const integer = whole.replace(/^0+(?=\d)/, "");

  // DECIMAL(14, 2): at most 12 digits before the point.
  if (integer.length > 12 || fraction.length > options.minorUnits) return null;

  const isZero = !/[1-9]/.test(integer + fraction);

  if (isZero && options.allowZero !== true) return null;
  if (sign && options.allowNegative !== true) return null;

  return `${isZero ? "" : sign}${integer}${fraction ? `.${fraction}` : ""}`;
}

/** The amount without its sign, for editing an expense as a positive number. */
export const withoutSign = (amount: string) => amount.replace(/^-/, "");
