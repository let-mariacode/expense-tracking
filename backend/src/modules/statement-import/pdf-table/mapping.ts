import { DEFAULT_TIME_ZONE } from "../../../shared/validation/timezone.js";
import type { GenericMapping } from "../parsers/generic.mapping.js";
import type { Grid } from "../types.js";
import type { DateFormat } from "../values.js";

import { isAccountAmount, roleOf, type ColumnRole } from "./header.js";

function dateFormatOf(values: readonly string[]): DateFormat {
  if (values.some((value) => /^\d{4}-/.test(value))) return "ISO";

  const slashed = values.map((value) => /^(\d{1,2})\/(\d{1,2})\//.exec(value)).filter(Boolean);

  if (slashed.length === 0) return "DD.MM.YYYY";

  // Only a second number above 12 proves the American order.
  return slashed.some((match) => Number(match?.[2]) > 12) ? "MM/DD/YYYY" : "DD/MM/YYYY";
}

/** The columns by the words of the header, or nothing when a needed one was not recognized. */
export function suggestMapping(grid: Grid): GenericMapping | undefined {
  const names = (grid[0] ?? []).map(String);
  const roles = names.map(roleOf);

  const all = (role: ColumnRole) =>
    roles.flatMap((found, index) => (found === role ? [index] : []));

  const first = (role: ColumnRole) => {
    const index = all(role)[0];

    return index === undefined ? undefined : index + 1;
  };

  const date = first("date");

  const amounts = all("amount");
  const account = amounts.find((index) => isAccountAmount(names[index] as string));
  const own = amounts.find((index) => index !== account) ?? account;

  const debit = first("debit");
  const credit = first("credit");

  const split = own === undefined && debit !== undefined && credit !== undefined;

  if (date === undefined || (own === undefined && !split)) return undefined;

  const currency = first("currency");
  const time = first("time");
  const description = first("description");
  const balance = first("balance");

  return {
    header_row: 1,
    date,
    date_format: dateFormatOf(grid.slice(1).map((row) => String(row[date - 1] ?? ""))),
    time_zone: DEFAULT_TIME_ZONE,
    invert_sign: false,
    decimal_separator: "auto",
    ...(time === undefined ? {} : { time }),
    ...(description === undefined ? {} : { description }),
    ...(split ? { debit, credit } : { amount: (own as number) + 1 }),
    ...(currency === undefined ? {} : { currency }),
    // The second amount only means something when the rows say what currency the first one is in.
    ...(account !== undefined && account !== own && currency !== undefined
      ? { settlement_amount: account + 1 }
      : {}),
    ...(balance === undefined ? {} : { balance }),
  };
}

const SIGNS: Record<string, string[]> = {
  UAH: ["UAH", "грн\\.?", "₴"],
  USD: ["USD", "\\$"],
  EUR: ["EUR", "€"],
  GBP: ["GBP", "£"],
  PLN: ["PLN", "zł"],
};

/**
 * Takes the wallet's own currency sign off the figures. Another sign is left in place, so that a
 * foreign amount is reported as an error and not booked as the wallet's money.
 */
export function stripCurrency(grid: Grid, mapping: GenericMapping, currency: string): Grid {
  const money = [
    mapping.amount,
    mapping.debit,
    mapping.credit,
    mapping.settlement_amount,
    mapping.balance,
  ].flatMap((ref) => {
    if (ref === undefined) return [];

    return typeof ref === "number" ? [ref - 1] : [(grid[0] ?? []).indexOf(ref)];
  });

  const sign = new RegExp(`(${(SIGNS[currency] ?? [currency]).join("|")})`, "gi");

  return grid.map((row, line) =>
    line === 0
      ? row
      : row.map((cell, index) =>
          money.includes(index) ? String(cell).replace(sign, "").trim() : cell,
        ),
  );
}
