import { Decimal } from "../../../shared/money/decimal.js";
import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
  RowError,
  RowSkip,
  StatementFileError,
  toRaw,
  type Grid,
  type ParseContext,
  type PdfCell,
  type PdfLine,
  type RowOutcome,
  type StatementParser,
} from "../types.js";
import {
  cellText,
  isEmptyCell,
  parseAmountCell,
  parseCurrencyCell,
  parseDateTimeCell,
} from "../values.js";

import { foundColumns } from "./found-columns.js";

const COLUMN = {
  type: 0,
  product: 1,
  startedDate: 2,
  completedDate: 3,
  description: 4,
  amount: 5,
  fee: 6,
  currency: 7,
  state: 8,
  balance: 9,
} as const;

const COLUMN_COUNT = 10;

export const REVOLUT_TIME_ZONE = "Europe/Kyiv";

export const revolutParser: StatementParser = {
  parsePdf: parsePdfLines,
  parse(grid: Grid, context): RowOutcome[] {
    const header = grid[0] ?? [];

    if (header.filter((cell) => !isEmptyCell(cell)).length < COLUMN_COUNT) {
      throw new StatementFileError(
        "layout_not_recognized",
        `Expected a header row with ${COLUMN_COUNT} columns (Type, Product, Started Date, Completed Date, Description, Amount, Fee, Currency, State, Balance). ${foundColumns(header)}`,
      );
    }

    const outcomes: RowOutcome[] = [];

    for (let index = 1; index < grid.length; index++) {
      const row = grid[index] ?? [];

      if (row.every(isEmptyCell)) continue;

      outcomes.push(
        rowOutcome(index + 1, toRaw(row), () => {
          const state = cellText(row[COLUMN.state]).toUpperCase();

          if (state !== "COMPLETED") {
            throw new RowSkip(
              `state_${state.toLowerCase() || "empty"}`,
              `The state is ${state || "empty"}, not COMPLETED`,
            );
          }

          const currency = parseCurrencyCell(row[COLUMN.currency]);
          const amount = parseAmountCell(row[COLUMN.amount], ".");

          const fee = isEmptyCell(row[COLUMN.fee])
            ? new Decimal(0)
            : parseAmountCell(row[COLUMN.fee], ".");

          if (fee.isNegative()) throw new RowError("invalid_amount", "The fee is negative");

          const total = amount.minus(fee);

          return toNormalizedTransaction({
            occurredAt: parseDateTimeCell(row[COLUMN.completedDate], {
              format: "ISO",
              timeZone: REVOLUT_TIME_ZONE,
            }),
            amount: total,
            currency,
            settlementAmount: total,
            settlementCurrency: currency,
            walletCurrency: context.walletCurrency,
            description: cellText(row[COLUMN.description]) || cellText(row[COLUMN.type]),
          });
        }),
      );
    }

    return outcomes;
  },
};

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const DATE_CELL = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})$/;

const MONEY_CELL = /^([-−+])?\s*([€£$¥₴]|[A-Z]{3})?\s*([-−+])?\s*(\d[\d,]*\.\d{2})\s*([A-Z]{3})?$/;

const SYMBOL_CURRENCY: Record<string, string> = {
  "€": "EUR",
  "£": "GBP",
  $: "USD",
  "¥": "JPY",
  "₴": "UAH",
};

function readMoney(
  text: string,
): { negative: boolean; currency?: string; value: string } | undefined {
  const match = MONEY_CELL.exec(text.trim());

  if (!match) return undefined;

  const code = match[2] ?? match[5];

  const currency = code
    ? (SYMBOL_CURRENCY[code] ?? (/^[A-Z]{3}$/.test(code) ? code : undefined))
    : undefined;

  return {
    negative: Boolean(match[1] === "-" || match[1] === "−" || match[3] === "-" || match[3] === "−"),
    ...(currency ? { currency } : {}),
    value: (match[4] ?? "").replace(/,/g, ""),
  };
}

function parseDateText(text: string): Date | undefined {
  const match = DATE_CELL.exec(text.trim());

  if (!match) return undefined;

  const month = MONTHS[(match[2] ?? "").slice(0, 3).toLowerCase()];

  const day = Number(match[1]);
  const year = Number(match[3]);

  if (!month || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return undefined;

  return new Date(Date.UTC(year, month - 1, day, 12));
}

type Section = "pending" | "completed" | "reverted";

interface Columns {
  out: number;
  in: number;
  balance?: number;
}

const centre = (cell: PdfCell) => (cell.x0 + cell.x1) / 2;

function readColumns(cells: PdfCell[]): Columns | undefined {
  const out = cells.find((cell) => /^money out$/i.test(cell.text));
  const incoming = cells.find((cell) => /^money in$/i.test(cell.text));

  if (!out || !incoming || !cells.some((cell) => /^description$/i.test(cell.text)))
    return undefined;

  const balance = cells.find((cell) => /^balance$/i.test(cell.text));

  return {
    out: centre(out),
    in: centre(incoming),
    ...(balance ? { balance: centre(balance) } : {}),
  };
}

interface Entry {
  section: Section;
  date: Date;
  title: string;
  out?: string;
  in?: string;
  balance?: string;
  fee?: string;
  reference?: string;
  extra: { currency?: string; value: string }[];
}

interface Statement {
  currency: string;
  entries: Entry[];
}

function parsePdfLines(lines: PdfLine[], context: ParseContext): RowOutcome[] {
  const statements: Statement[] = [];

  let currency: string | undefined;
  let section: Section | undefined;
  let columns: Columns | undefined;
  let current: Statement | undefined;
  let entry: Entry | undefined;

  const closeEntry = () => {
    entry = undefined;
  };

  for (const line of lines) {
    const cells = line.cells;
    const head = cells[0];

    if (!head) continue;

    const text = cells.map((cell) => cell.text).join(" ");

    const title = /^([A-Z]{3}) Statement$/.exec(head.text.trim());

    if (title) {
      currency = title[1];

      continue;
    }

    if (/^Balance summary$/i.test(head.text.trim())) {
      closeEntry();

      current = { currency: currency ?? "", entries: [] };
      statements.push(current);
      section = undefined;
      columns = undefined;

      continue;
    }

    const heading = /^(Pending|Account transactions|Reverted) from\b/i.exec(head.text.trim());

    if (heading) {
      closeEntry();

      const name = (heading[1] ?? "").toLowerCase();

      section = name === "pending" ? "pending" : name === "reverted" ? "reverted" : "completed";

      continue;
    }

    const header = readColumns(cells);

    if (header) {
      closeEntry();

      columns = header;

      continue;
    }

    if (/^(Report lost or stolen card|© \d{4}|Page \d+ of \d+)/i.test(text)) {
      closeEntry();

      continue;
    }

    if (!current || !section || !columns) continue;

    const date = parseDateText(head.text);

    if (date && head.x0 < (cells[1]?.x0 ?? Number.POSITIVE_INFINITY) - 20) {
      const money = cells.slice(1).filter((cell) => readMoney(cell.text));
      const words = cells.slice(1).filter((cell) => !readMoney(cell.text));

      entry = {
        section,
        date,
        title: words
          .map((cell) => cell.text)
          .join(" ")
          .trim(),
        extra: [],
      };

      for (const cell of money) {
        const parsed = readMoney(cell.text);

        if (!parsed) continue;

        const distance = (target: number | undefined) =>
          target === undefined ? Number.POSITIVE_INFINITY : Math.abs(centre(cell) - target);

        const nearest = Math.min(
          distance(columns.out),
          distance(columns.in),
          distance(columns.balance),
        );

        if (nearest === distance(columns.balance)) entry.balance = cell.text;
        else if (nearest === distance(columns.out)) entry.out = cell.text;
        else entry.in = cell.text;
      }

      current.entries.push(entry);

      continue;
    }

    if (!entry) continue;

    for (const cell of cells) {
      const fee = /^Fee:\s*(.+)$/i.exec(cell.text);
      const reference = /^Reference:\s*(.+)$/i.exec(cell.text);
      const money = readMoney(cell.text);

      if (fee) entry.fee = (fee[1] ?? "").trim();
      else if (reference) entry.reference = (reference[1] ?? "").trim();
      else if (money && centre(cell) > columns.out - 40 && !/^Revolut Rate/i.test(cell.text)) {
        entry.extra.push({
          ...(money.currency ? { currency: money.currency } : {}),
          value: money.value,
        });
      }
    }
  }

  const known = statements.filter((statement) => statement.currency !== "");

  if (known.length === 0) {
    throw new StatementFileError(
      "layout_not_recognized",
      'Expected the Revolut statement ("EUR Statement", "Balance summary", the table Date, Description, Money out, Money in, Balance) in the PDF',
    );
  }

  const mine = known.filter((statement) => statement.currency === context.walletCurrency);

  if (mine.length === 0) {
    throw new StatementFileError(
      "currency_mismatch",
      `The PDF has ${known.map((statement) => statement.currency).join(", ")} statements, the wallet is in ${context.walletCurrency}`,
    );
  }

  const outcomes: RowOutcome[] = [];

  for (const statement of mine) {
    for (const row of statement.entries) {
      const raw = toRaw([
        row.date.toISOString().slice(0, 10),
        row.title,
        row.out ?? null,
        row.in ?? null,
        row.balance ?? null,
      ]);

      const outcome = rowOutcome(outcomes.length + 1, raw, () => {
        if (row.section !== "completed") {
          throw new RowSkip(`state_${row.section}`, `The row is ${row.section}, not completed`);
        }

        const flow = row.in ?? row.out;
        const moved = flow === undefined ? undefined : readMoney(flow);

        if (!moved || (row.in !== undefined && row.out !== undefined)) {
          throw new RowError(
            "invalid_amount",
            "The row has no single Money out or Money in amount",
          );
        }

        const walletCurrency = statement.currency;

        if (moved.currency && moved.currency !== walletCurrency) {
          throw new RowError(
            "currency_mismatch",
            `The row is in ${moved.currency}, the statement is in ${walletCurrency}`,
          );
        }

        const sign = row.in !== undefined ? 1 : -1;

        const settlement = parseAmountCell(moved.value, ".").times(sign);

        const foreign = row.extra.find((cell) => cell.currency && cell.currency !== walletCurrency);

        const amount = foreign ? parseAmountCell(foreign.value, ".").abs().times(sign) : settlement;

        const description = [row.title, row.reference ? `(${row.reference})` : ""]
          .filter(Boolean)
          .join(" ");

        return toNormalizedTransaction({
          occurredAt: row.date,
          amount,
          currency: foreign?.currency ?? walletCurrency,
          settlementAmount: settlement,
          settlementCurrency: walletCurrency,
          walletCurrency: context.walletCurrency,
          description,
        });
      });

      if (outcome.kind === "transaction" && row.balance !== undefined) {
        const balance = readMoney(row.balance);

        if (balance) outcome.balanceAfter = parseAmountCell(balance.value, ".").toString();
      }

      outcomes.push(outcome);
    }
  }

  return outcomes;
}
