export function parseAmountInput(
  input: string,
  options: { minorUnits: number; allowNegative?: boolean; allowZero?: boolean },
): string | null {
  const compact = input.replace(/\s/g, "").replace(",", ".");
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(compact);

  if (!match) return null;

  const [, sign = "", whole = "", fraction = ""] = match;

  const integer = whole.replace(/^0+(?=\d)/, "");

  if (integer.length > 12 || fraction.length > options.minorUnits) return null;

  const isZero = !/[1-9]/.test(integer + fraction);

  if (isZero && options.allowZero !== true) return null;

  if (sign && options.allowNegative !== true) return null;

  return `${isZero ? "" : sign}${integer}${fraction ? `.${fraction}` : ""}`;
}

export const withoutSign = (amount: string) => amount.replace(/^-/, "");
