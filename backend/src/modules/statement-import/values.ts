import { Decimal } from "../../shared/money/decimal.js";
import { isKnownCurrency, isSupportedCurrency } from "../../shared/money/currencies.js";
import { fitsMoneyColumn, hasValidMinorUnits, serializeMoney } from "../../shared/money/money.js";
import { RowError, type Cell } from "./types.js";
import { zonedTimeToUtc } from "./time-zone.js";

/** Trimmed text of a cell; empty for an empty cell. Numbers are written without exponent noise. */
export function cellText(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) return "";

  if (typeof cell === "number") return Number.isFinite(cell) ? String(cell) : "";

  if (typeof cell === "boolean") return cell ? "TRUE" : "FALSE";

  return cell.replace(/\r\n?/g, "\n").trim();
}

export const isEmptyCell = (cell: Cell | undefined) => cellText(cell) === "";

export type DecimalSeparator = "auto" | "." | ",";

/**
 * A money amount from a cell, as a Decimal. Never goes through floating point
 * arithmetic: a number cell is turned into its shortest decimal text, rounded
 * to 15 significant digits (what a spreadsheet shows), a text cell is parsed
 * as text.
 *
 * Text may have spaces (also non-breaking) as thousands separators, a "+" or
 * a minus (also the typographic one), and "." or "," as the decimal separator.
 * With "auto", the last separator is the decimal one when a text has both; a
 * lone separator is the decimal one ("1,234" is 1.234, which then fails the
 * minor-units check instead of silently becoming 1234).
 */
export function parseAmountCell(
  cell: Cell | undefined,
  separator: DecimalSeparator = "auto",
): Decimal {
  if (typeof cell === "number") {
    if (!Number.isFinite(cell)) throw new RowError("invalid_amount", "The amount is not a number");

    return new Decimal(String(cell)).toSignificantDigits(15);
  }

  let text = cellText(cell);

  if (text === "") throw new RowError("invalid_amount", "The amount is empty");

  text = text.replace(/[−‒–]/g, "-").replace(/[\s  ']/g, "");

  const match = /^([+-]?)([0-9.,]+)$/.exec(text);

  if (!match) throw new RowError("invalid_amount", "The amount is not a number");

  const sign = match[1] ?? "";
  const digits = match[2] ?? "";

  const normalized = normalizeSeparators(digits, separator);

  if (normalized === undefined) throw new RowError("invalid_amount", "The amount is not a number");

  return new Decimal(`${sign === "-" ? "-" : ""}${normalized}`);
}

function normalizeSeparators(digits: string, separator: DecimalSeparator): string | undefined {
  const lastDot = digits.lastIndexOf(".");
  const lastComma = digits.lastIndexOf(",");

  let decimalAt = -1;

  if (separator === ".") decimalAt = lastDot;
  else if (separator === ",") decimalAt = lastComma;
  else if (lastDot >= 0 && lastComma >= 0) decimalAt = Math.max(lastDot, lastComma);
  else {
    const only = Math.max(lastDot, lastComma);
    const char = lastDot >= 0 ? "." : ",";

    // "1.234.567" is grouped thousands; one lone separator is the decimal point.
    decimalAt = only >= 0 && digits.split(char).length === 2 ? only : -1;
  }

  const whole = decimalAt >= 0 ? digits.slice(0, decimalAt) : digits;
  const fraction = decimalAt >= 0 ? digits.slice(decimalAt + 1) : "";

  // Any separator left in the whole part is a thousands separator, and the
  // fraction must be plain digits.
  const cleanWhole = whole.replace(/[.,]/g, "");

  // Thousands separators sit between groups of exactly three digits.
  if (/[.,]/.test(whole) && !/^\d{1,3}([.,]\d{3})+$/.test(whole)) return undefined;

  if (!/^\d*$/.test(cleanWhole) || !/^\d*$/.test(fraction)) return undefined;

  if (cleanWhole === "" && fraction === "") return undefined;

  return `${cleanWhole === "" ? "0" : cleanWhole}${fraction === "" ? "" : `.${fraction}`}`;
}

export function parseCurrencyCell(cell: Cell | undefined): string {
  const code = cellText(cell).toUpperCase();

  if (!/^[A-Z]{3}$/.test(code))
    throw new RowError("invalid_currency", "The currency is not a 3-letter code");

  if (!isKnownCurrency(code)) throw new RowError("invalid_currency", `Unknown currency ${code}`);

  if (!isSupportedCurrency(code)) {
    throw new RowError("unsupported_currency", `Currency ${code} is not supported`);
  }

  return code;
}

/** An amount that fits the currency's minor units and the money column, as a canonical string. */
export function checkedMoney(value: Decimal, currency: string): string {
  if (!hasValidMinorUnits(value, currency)) {
    throw new RowError("invalid_amount", `Too many decimal places for ${currency}`);
  }

  if (!fitsMoneyColumn(value)) throw new RowError("invalid_amount", "The amount is too large");

  return serializeMoney(value, currency);
}

export const DATE_FORMATS = ["ISO", "DD.MM.YYYY", "DD/MM/YYYY", "MM/DD/YYYY"] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MIN_YEAR = 1900;

const MAX_YEAR = 2100;

function validParts(parts: LocalParts): boolean {
  const { year, month, day, hour, minute, second } = parts;

  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) return false;

  if (hour > 23 || minute > 59 || second > 59) return false;

  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Days since 1899-12-30: Excel's date system (the 1900 one, with its leap-year quirk handled by the epoch). */
const EXCEL_EPOCH_MS = Date.UTC(1899, 11, 30);

const DAY_MS = 86_400_000;

function excelSerialParts(serial: number): LocalParts | undefined {
  if (!Number.isFinite(serial) || serial < 1 || serial >= 109_000) return undefined;

  // Whole seconds: the fraction of a day is rounded, so 0.999999 does not become the next day by accident.
  const totalSeconds = Math.round(serial * 86_400);
  const date = new Date(EXCEL_EPOCH_MS + totalSeconds * 1000);

  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: date.getUTCHours(),
    minute: date.getUTCMinutes(),
    second: date.getUTCSeconds(),
  };
}

const TIME = String.raw`(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?)?`;

const PATTERNS: Record<DateFormat, { regex: RegExp; order: readonly ("y" | "m" | "d")[] }> = {
  ISO: {
    regex: new RegExp(
      String.raw`^(\d{4})-(\d{1,2})-(\d{1,2})${TIME}\s*(Z|[+-]\d{2}:?\d{2})?$`,
      "i",
    ),
    order: ["y", "m", "d"],
  },
  "DD.MM.YYYY": {
    regex: new RegExp(String.raw`^(\d{1,2})\.(\d{1,2})\.(\d{4})${TIME}$`),
    order: ["d", "m", "y"],
  },
  "DD/MM/YYYY": {
    regex: new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4})${TIME}$`),
    order: ["d", "m", "y"],
  },
  "MM/DD/YYYY": {
    regex: new RegExp(String.raw`^(\d{1,2})/(\d{1,2})/(\d{4})${TIME}$`),
    order: ["m", "d", "y"],
  },
};

const invalidDate = () =>
  new RowError("invalid_date", "The date is empty or not in the expected format");

const invalidTime = () => new RowError("invalid_date", "The time is not in the expected format");

/**
 * The instant of a date (and optional time) cell. Text is read in the given
 * format; a number is an Excel date serial. The wall-clock time is taken to
 * be in `timeZone`, unless the ISO text has its own "Z" or offset.
 */
export function parseDateTimeCell(
  cell: Cell | undefined,
  options: { format: DateFormat; timeZone: string },
): Date {
  let parts: LocalParts | undefined;
  let offsetText: string | undefined;

  if (typeof cell === "number") {
    parts = excelSerialParts(cell);
  } else {
    const text = cellText(cell).replace(/\s+/g, " ");
    const pattern = PATTERNS[options.format];
    const match = pattern.regex.exec(text);

    if (!match) throw invalidDate();

    const value = { y: 0, m: 0, d: 0 };

    pattern.order.forEach((key, index) => {
      value[key] = Number(match[index + 1]);
    });

    parts = {
      year: value.y,
      month: value.m,
      day: value.d,
      hour: Number(match[4] ?? 0),
      minute: Number(match[5] ?? 0),
      second: Number(match[6] ?? 0),
    };

    offsetText = match[7];
  }

  if (!parts || !validParts(parts)) throw invalidDate();

  if (offsetText) {
    const wall = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );

    if (/^z$/i.test(offsetText)) return new Date(wall);

    const sign = offsetText.startsWith("-") ? -1 : 1;
    const digits = offsetText.slice(1).replace(":", "");
    const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2));

    return new Date(wall - sign * minutes * 60_000);
  }

  return zonedTimeToUtc(parts, options.timeZone);
}

/** The time of day of a cell (text "HH:MM[:SS]" or a fraction of a day), as seconds. */
export function parseTimeOfDay(cell: Cell | undefined): number {
  if (typeof cell === "number") {
    if (cell < 0 || cell >= 1) throw invalidTime();

    return Math.round(cell * 86_400) % 86_400;
  }

  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(cellText(cell));

  if (!match) throw invalidTime();

  const [hour, minute, second] = [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)];

  if (hour > 23 || minute > 59 || second > 59) throw invalidTime();

  return hour * 3600 + minute * 60 + second;
}

export { DAY_MS };
