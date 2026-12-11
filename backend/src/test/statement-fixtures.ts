import { buildXlsx, type TestCell } from "./xlsx-writer.js";

/**
 * Synthetic statements for the import tests. Every name, card number and
 * amount here is invented; the layouts follow the format descriptions in
 * docs/phase-4-statement-import.md.
 */

const PRIVAT_HEADER: TestCell[] = [
  "Дата",
  "Категория",
  "Карта",
  "Описание операции",
  "Сумма в валюте карты",
  "Валюта карты",
  "Сумма в валюте транзакции",
  "Валюта транзакции",
  "Остаток после операции",
];

const PRIVAT_TITLE: TestCell[][] = [
  ["ПриватБанк"],
  ["Выписка по карте"],
  ["Иванов Иван Иванович"],
  ["5168********1234"],
  ["Период: 01.11.2026 - 30.11.2026"],
];

/** Excel serial of a day and time, as a spreadsheet stores a date. */
export function excelSerial(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
): number {
  const days = (Date.UTC(year, month - 1, day) - Date.UTC(1899, 11, 30)) / 86_400_000;

  return days + (hour * 3600 + minute * 60 + second) / 86_400;
}

export const privatRow = (
  date: TestCell,
  description: string,
  amount: TestCell,
  options: {
    category?: string;
    currency?: string;
    foreignAmount?: TestCell;
    foreignCurrency?: string;
    balance?: TestCell;
  } = {},
): TestCell[] => [
  date,
  options.category ?? "Продукты",
  "5168********1234",
  description,
  amount,
  options.currency ?? "UAH",
  options.foreignAmount ?? amount,
  options.foreignCurrency ?? options.currency ?? "UAH",
  options.balance ?? "1000.00",
];

/** A PrivatBank XLSX: title rows, header, the given rows, and two total rows. */
export function privatXlsx(rows: TestCell[][], options: { totals?: boolean } = {}): Buffer {
  const totals: TestCell[][] =
    options.totals === false
      ? []
      : [
          [null],
          ["Итого за период"],
          [null, null, null, "Оборот", "-1234.56", "UAH", null, null, "9999.99"],
        ];

  return buildXlsx([...PRIVAT_TITLE, PRIVAT_HEADER, ...rows, ...totals]);
}

export const REVOLUT_HEADER = [
  "Type",
  "Product",
  "Started Date",
  "Completed Date",
  "Description",
  "Amount",
  "Fee",
  "Currency",
  "State",
  "Balance",
];

export const revolutLine = (
  type: string,
  started: string,
  completed: string,
  description: string,
  amount: string,
  fee: string,
  currency: string,
  state: string,
  balance: string,
) =>
  [type, "Current", started, completed, description, amount, fee, currency, state, balance].join(
    ",",
  );

export const revolutCsv = (lines: string[]) =>
  Buffer.from([REVOLUT_HEADER.join(","), ...lines].join("\n") + "\n");

export const WISE_HEADER = [
  "TransferWise ID",
  "Date",
  "Date Time",
  "Amount",
  "Currency",
  "Description",
  "Payment Reference",
  "Running Balance",
  "Exchange From",
  "Exchange To",
  "Exchange Rate",
  "Payer Name",
  "Payee Name",
  "Payee Account Number",
  "Merchant",
  "Card Last Four Digits",
  "Card Holder Full Name",
  "Attachment",
  "Note",
  "Total fees",
  "Exchange To Amount",
  "Transaction Type",
  "Transaction Details Type",
];

/** One Wise CSV row: only the columns the parser reads are given, the rest are empty. */
export function wiseLine(fields: Record<string, string>): string {
  return WISE_HEADER.map((name) => {
    const value = fields[name] ?? "";

    return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  }).join(",");
}

export const wiseCsv = (lines: string[]) =>
  Buffer.from([WISE_HEADER.join(","), ...lines].join("\n") + "\n");
