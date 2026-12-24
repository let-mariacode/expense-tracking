import { normalizeText } from "../../../shared/text/normalize.js";
import type { PdfLine } from "../types.js";

export type ColumnRole =
  | "date"
  | "time"
  | "description"
  | "amount"
  | "debit"
  | "credit"
  | "currency"
  | "balance";

// The first match wins, so the order matters: "Дата списання" is a date and "Сума списання" a debit.
const WORDS: readonly (readonly [ColumnRole, RegExp])[] = [
  ["date", /^(дата|date\b|data\b|datum|fecha)/],
  ["balance", /(залишок|остаток|баланс|balance|saldo|solde|kontostand)/],
  [
    "debit",
    /(дебет|витрат|списан|видат|расход|debit|withdraw|paid out|money out|outgoing|obciążen)/,
  ],
  [
    "credit",
    /(кредит|надходж|зарахув|приход|поступлен|зачислен|credit|deposit|paid in|money in|incoming|uznani)/,
  ],
  ["amount", /(сума|сумма|amount|betrag|kwota|montant|importe)/],
  ["time", /^(час\b|время|time\b|godzina)/],
  ["currency", /(валют|currency|waluta|währung|devise)/],
  [
    "description",
    /(опис|деталі|детали|признач|назначен|description|details|narrative|payee|merchant|transaction|операц|операци|opis|beschreibung|verwendungszweck|libellé|concept)/,
  ],
];

export function roleOf(name: string): ColumnRole | undefined {
  const text = normalizeText(name);

  // `\b` knows only Latin letters, so the Cyrillic word is closed by hand.
  if (/^час($|[^а-яіїєґ])/.test(text)) return "time";

  return WORDS.find(([, words]) => words.test(text))?.[0];
}

/** Whether a column of amounts is in the currency of the card or account. */
export const isAccountAmount = (name: string) =>
  /(карт|рахун|счет|счёт|account|card\b|kart|konto)/.test(normalizeText(name));

const DATE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](\d{4}|\d{2}))(?!\d)/;

export const startsWithDate = (text: string) => DATE.test(text.trim());

/** How many columns of a table a line names, or 0 when it cannot be the header of a statement. */
export function headerScore(line: PdfLine): number {
  const roles = line.cells.map((cell) => roleOf(cell.text)).filter((role) => role !== undefined);

  const hasMoney = roles.some((role) => ["amount", "debit", "credit"].includes(role));

  return roles.includes("date") && hasMoney && roles.length >= 2 ? new Set(roles).size : 0;
}

export function signatureOf(names: readonly string[]): string {
  return names.map((name) => normalizeText(name)).join("|");
}
