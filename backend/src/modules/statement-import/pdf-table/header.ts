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

  if (/^час($|[^а-яіїєґ])/.test(text)) return "time";

  return WORDS.find(([, words]) => words.test(text))?.[0];
}

export const isAccountAmount = (name: string) =>
  /(карт|рахун|счет|счёт|account|card\b|kart|konto)/.test(normalizeText(name));

const DATE = /^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](\d{4}|\d{2}))(?!\d)/;

export const startsWithDate = (text: string) => DATE.test(text.trim());

export function headerScore(line: PdfLine): number {
  const roles = line.cells.map((cell) => roleOf(cell.text)).filter((role) => role !== undefined);

  const hasMoney = roles.some((role) => ["amount", "debit", "credit"].includes(role));

  return roles.includes("date") && hasMoney && roles.length >= 2 ? new Set(roles).size : 0;
}

export function signatureOf(names: readonly string[]): string {
  return names.map((name) => normalizeText(name)).join("|");
}
