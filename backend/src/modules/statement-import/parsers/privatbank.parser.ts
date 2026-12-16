import { Decimal } from "../../../shared/money/decimal.js";
import { normalizeText } from "../../../shared/text/normalize.js";
import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
  RowError,
  StatementFileError,
  toRaw,
  type Cell,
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

/**
 * Columns A to J of the PrivatBank card statement, in this order. Only A, D
 * and E to H are read; the category, card, balance and balance currency
 * (B, C, I, J) are not.
 */
const COLUMN = {
  date: 0,
  category: 1,
  card: 2,
  description: 3,
  cardAmount: 4,
  cardCurrency: 5,
  transactionAmount: 6,
  transactionCurrency: 7,
  balance: 8,
  balanceCurrency: 9,
} as const;

/** Rows scanned from the top for the header row; the title block above it is 4 to 6 rows. */
const HEADER_SEARCH_ROWS = 30;

/** PrivatBank is a Ukrainian bank: the times in its statements are Kyiv time. */
export const PRIVATBANK_TIME_ZONE = "Europe/Kyiv";

function isHeaderRow(row: Cell[]): boolean {
  const first = normalizeText(cellText(row[COLUMN.date]));

  // "Дата" and "Дата и время" (Russian), "Дата" and "Дата і час" (Ukrainian).
  if (!first.startsWith("дата")) return false;

  // The amount column is "Сумма в валюте карты" / "Сума в валюті картки".
  return normalizeText(cellText(row[COLUMN.cardAmount])).startsWith("сум");
}

function parseRow(row: Cell[], walletCurrency: string) {
  const cardCurrency = parseCurrencyCell(row[COLUMN.cardCurrency]);
  const cardAmount = parseAmountCell(row[COLUMN.cardAmount]);

  const occurredAt = parseDateTimeCell(row[COLUMN.date], {
    format: "DD.MM.YYYY",
    timeZone: PRIVATBANK_TIME_ZONE,
  });

  // E is the real operation on the card, in the card's currency, signed:
  // negative for money out. G is the magnitude in the transaction currency H.
  // When H is empty or equals the card currency, E is the amount as it is: G
  // can differ from it in that case (e.g. a transfer where G is the sender's
  // amount before a fee) and is not used. Otherwise the amount is |G| in H,
  // with the sign of E.
  const hasForeign =
    !isEmptyCell(row[COLUMN.transactionCurrency]) &&
    !isEmptyCell(row[COLUMN.transactionAmount]) &&
    parseCurrencyCell(row[COLUMN.transactionCurrency]) !== cardCurrency;

  let currency = cardCurrency;
  let amount = cardAmount;

  if (hasForeign) {
    currency = parseCurrencyCell(row[COLUMN.transactionCurrency]);
    amount = parseAmountCell(row[COLUMN.transactionAmount])
      .abs()
      .times(cardAmount.isNegative() ? -1 : 1);
  }

  return toNormalizedTransaction({
    occurredAt,
    amount: cardAmount.isZero() ? new Decimal(0) : amount,
    currency,
    settlementAmount: cardAmount,
    settlementCurrency: cardCurrency,
    walletCurrency,
    description: cellText(row[COLUMN.description]),
  });
}

/**
 * The balance after the operation (column I, its currency in J when present),
 * or undefined when the cell is empty, unreadable or in another currency than
 * the card. Never an error: the balance is only used to work out the opening one.
 */
function readBalance(row: Cell[], walletCurrency: string): string | undefined {
  try {
    if (isEmptyCell(row[COLUMN.balance])) return undefined;

    if (
      !isEmptyCell(row[COLUMN.balanceCurrency]) &&
      parseCurrencyCell(row[COLUMN.balanceCurrency]) !== parseCurrencyCell(row[COLUMN.cardCurrency])
    ) {
      return undefined;
    }

    if (parseCurrencyCell(row[COLUMN.cardCurrency]) !== walletCurrency) return undefined;

    return parseAmountCell(row[COLUMN.balance]).toString();
  } catch {
    return undefined;
  }
}

/** True when column A of the row holds something that reads as a date. */
function hasDate(row: Cell[]): boolean {
  try {
    parseDateTimeCell(row[COLUMN.date], { format: "DD.MM.YYYY", timeZone: PRIVATBANK_TIME_ZONE });

    return true;
  } catch {
    return false;
  }
}

/**
 * PrivatBank card statement (XLSX; the same layout saved as CSV also works):
 * a few title rows, a header row, then one transaction per row in columns
 * A to I. Rows after the last transaction (totals) and blank rows are ignored.
 * See docs/phase-4-statement-import.md for the layout.
 */
export const privatbankParser: StatementParser = {
  parsePdf: parsePdfLines,
  parse(grid: Grid, context): RowOutcome[] {
    const headerIndex = grid.slice(0, HEADER_SEARCH_ROWS).findIndex(isHeaderRow);

    if (headerIndex < 0) {
      throw new StatementFileError(
        "layout_not_recognized",
        "The PrivatBank table header (Date, Category, Card, Description, Amount, ...) was not found in the first rows",
      );
    }

    let lastTransaction = -1;

    for (let index = grid.length - 1; index > headerIndex; index--) {
      if (hasDate(grid[index] ?? [])) {
        lastTransaction = index;

        break;
      }
    }

    const outcomes: RowOutcome[] = [];

    for (let index = headerIndex + 1; index <= lastTransaction; index++) {
      const row = grid[index] ?? [];

      if (row.every(isEmptyCell)) continue;

      const outcome = rowOutcome(index + 1, toRaw(row), () =>
        parseRow(row, context.walletCurrency),
      );

      if (outcome.kind === "transaction") {
        outcome.balanceAfter = readBalance(row, context.walletCurrency);
      }

      outcomes.push(outcome);
    }

    return outcomes;
  },
};

/* ------------------------------------------------------------------ PDF */

const DATE_CELL = /^\d{2}\.\d{2}\.\d{4}$/;
const TIME_CELL = /^\d{2}:\d{2}$/;
const AMOUNT_CELL = /^[-−+]?\d[\d\s  ]*,\d{2}$/;
const CURRENCY_CELL = /^[A-Z]{3}$/;

/** Header words of the table; a line made only of these is part of the header. */
const HEADER_WORD =
  /^(дата|операції|картки|валюті|сума( у)?|комісій|знижок|залишок після|картка\s*\/\s*рахунок|деталі операції)$/i;

/** Description lines of one wrapped cell are this many line heights apart at most. */
const CONTINUATION_FACTOR = 1.35;

const centreOf = (cell: PdfCell) => (cell.x0 + cell.x1) / 2;

/** Order of the money columns of the table, left to right. */
const MONEY_COLUMNS = ["operation", "card", "fee", "discount", "balance"] as const;

type MoneyColumn = (typeof MONEY_COLUMNS)[number];

interface PdfLayout {
  /** Centre of each money column header. */
  centres: number[];
  /** The description column: from here (inclusive) to `descriptionTo`. */
  descriptionFrom: number;
  descriptionTo: number;
}

/** The header "Дата | Сума у | Сума у | Сума | Сума | Залишок після" and the lines under it. */
function findLayout(
  lines: PdfLine[],
  from: number,
): { index: number; layout: PdfLayout } | undefined {
  for (let index = from; index < lines.length; index++) {
    const cells = lines[index]?.cells ?? [];
    const last = cells.at(-1);

    if (cells.length !== 6 || !last || !/^залишок після$/i.test(last.text)) continue;

    let card: PdfCell | undefined;
    let details: PdfCell | undefined;

    for (const next of lines.slice(index + 1, index + 4)) {
      for (const cell of next.cells) {
        if (/^картка\s*\/\s*рахунок$/i.test(cell.text)) card = cell;

        if (/^деталі операції$/i.test(cell.text)) details = cell;
      }
    }

    const operation = cells[1];

    if (!card || !details || !operation) return undefined;

    return {
      index,
      layout: {
        centres: cells.slice(1).map(centreOf),
        // The text of the description column starts a little left of the centre of its
        // header; the card column's text must stay out of it.
        descriptionFrom: card.x1 + (details.x0 - card.x1) * 0.4,
        descriptionTo: operation.x0,
      },
    };
  }

  return undefined;
}

/** The money column an amount cell sits in: the one whose header centre is nearest. */
function moneyColumn(cell: PdfCell, centres: number[]): MoneyColumn {
  let best = 0;

  centres.forEach((centre, index) => {
    if (Math.abs(centre - centreOf(cell)) < Math.abs((centres[best] ?? 0) - centreOf(cell))) {
      best = index;
    }
  });

  return MONEY_COLUMNS[best] ?? "balance";
}

interface PdfRow {
  rowNumber: number;
  page: number;
  /** Baseline of the date line and distance to the time line under it (the line height). */
  dateY: number;
  lineHeight: number;
  date: string;
  time: string;
  /** Description pieces with their baseline, as found. */
  pieces: { y: number; x: number; text: string }[];
  money: Partial<Record<MoneyColumn, string>>;
  currency?: string;
  timeSeen?: boolean;
}

const lowestY = (row: PdfRow) =>
  Math.min(...row.pieces.map((piece) => piece.y), Number.POSITIVE_INFINITY);

/**
 * PrivatBank card statement as a PDF ("Виписка по картці" from Privat24), one
 * table with the columns Date | Card | Details | Amount in the operation
 * currency | Amount in the card currency | Fees | Discounts | Balance after.
 * (The one page "Довідка" with only the totals of the month has no table and
 * is refused.)
 *
 * A PDF has no table; the lines are put back into rows by position:
 *
 * - A row is a date line (`27.11.2026`, the money below) and the time line
 *   under it (`14:45`, the operation currency). Its text is vertically
 *   centred in the row, the description is top aligned: a description starts
 *   above the date line, may sit on the date and time lines, and may go on
 *   below them.
 * - Description lines between two rows belong to the next row, except those
 *   that go on from the last line of the previous row's description (no more
 *   than {@link CONTINUATION_FACTOR} line heights below it).
 * - Money columns are told apart by the distance to the header's columns.
 * - The amount is the amount in the card currency (the real change of the
 *   balance, the fee is in it already); in another operation currency, that
 *   amount and currency are the original one.
 * - Times are Kyiv time. The statement is in the card's currency
 *   ("Валюта рахунку").
 */
function parsePdfLines(lines: PdfLine[], context: ParseContext): RowOutcome[] {
  const first = findLayout(lines, 0);

  if (!first) {
    throw new StatementFileError(
      "layout_not_recognized",
      "The PrivatBank table header (Date, Card, Details, Amount, ...) was not found in the PDF. A one page summary (Довідка) has no transactions; download the statement (Виписка)",
    );
  }

  const accountCurrency =
    lines
      .slice(0, first.index)
      .flatMap((line) => line.cells)
      .map((cell) => /Валюта рахунку:\s*([A-Z]{3})/.exec(cell.text)?.[1])
      .find((code) => code !== undefined) ?? context.walletCurrency;

  const rows: PdfRow[] = [];
  const outcomes: RowOutcome[] = [];

  let layout = first.layout;
  let page = 0;
  let skipHeader = false;
  let current: PdfRow | undefined;
  let leading: PdfRow["pieces"] = [];
  let gapSwitched = false;

  const pieceOf = (cell: PdfCell, y: number) => ({ y, x: cell.x0, text: cell.text });

  const inDescription = (cell: PdfCell) =>
    cell.x0 >= layout.descriptionFrom && cell.x1 <= layout.descriptionTo;

  /** The money and the currency of a date or time line. */
  const addMoney = (row: PdfRow, line: PdfLine) => {
    for (const cell of line.cells) {
      if (cell.x0 < layout.descriptionTo - 1) continue;

      if (CURRENCY_CELL.test(cell.text)) {
        row.currency ??= cell.text;
      } else if (AMOUNT_CELL.test(cell.text)) {
        row.money[moneyColumn(cell, layout.centres)] = cell.text;
      }
    }
  };

  for (const [index, line] of lines.entries()) {
    const y = line.y ?? -index;

    if (line.page !== page) {
      page = line.page;
      current = undefined;
      leading = [];
      gapSwitched = false;
      skipHeader = false;

      const header = findLayout(lines, index);

      // The header repeats on every page; its position may move a little.
      if (header && lines[header.index]?.page === page) {
        layout = header.layout;
      }
    }

    const cells = line.cells;
    const head = cells[0];

    // The page header and the table header are not content. The table starts after the
    // header lines; before them there is nothing of the table on a page.
    if (head && /^залишок після$/i.test(cells.at(-1)?.text ?? "") && cells.length === 6) {
      skipHeader = true;

      continue;
    }

    if (skipHeader) {
      if (cells.length > 0 && cells.every((cell) => HEADER_WORD.test(cell.text))) continue;

      skipHeader = false;
    }

    if (!head) continue;

    if (head.x0 < layout.descriptionFrom && DATE_CELL.test(head.text)) {
      const time = lines[index + 1];
      const timeCell = time?.cells[0];
      const hasTime = time && time.page === line.page && timeCell && TIME_CELL.test(timeCell.text);

      const row: PdfRow = {
        rowNumber: rows.length + 1,
        page,
        dateY: y,
        lineHeight: hasTime ? Math.max(y - (time.y ?? y - 8), 1) : 8,
        date: head.text,
        time: hasTime ? (timeCell?.text ?? "") : "",
        pieces: leading,
        money: {},
      };

      leading = [];
      gapSwitched = false;

      for (const cell of cells) if (inDescription(cell)) row.pieces.push(pieceOf(cell, y));

      addMoney(row, line);
      rows.push(row);
      current = row;

      continue;
    }

    const previous = rows.at(-1);

    // The time line of the row just opened.
    if (
      previous &&
      current === previous &&
      TIME_CELL.test(head.text) &&
      head.x0 < layout.descriptionFrom &&
      previous.time === head.text &&
      previous.page === line.page &&
      !previous.timeSeen
    ) {
      previous.timeSeen = true;

      for (const cell of cells) if (inDescription(cell)) previous.pieces.push(pieceOf(cell, y));

      addMoney(previous, line);

      continue;
    }

    // Anything else: only description text in the description column counts.
    const texts = cells.filter(inDescription);

    if (texts.length === 0) continue;

    const continues =
      !gapSwitched &&
      current !== undefined &&
      current.page === line.page &&
      y >= lowestY(current) - current.lineHeight * CONTINUATION_FACTOR &&
      lowestY(current) !== Number.POSITIVE_INFINITY;

    for (const cell of texts) {
      if (continues && current) {
        current.pieces.push(pieceOf(cell, y));
      } else {
        gapSwitched = true;
        leading.push(pieceOf(cell, y));
      }
    }
  }

  for (const row of rows) {
    const description = row.pieces
      .toSorted((a, b) => b.y - a.y || a.x - b.x)
      .map((piece) => piece.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .replace(/[\s,]+$/, "")
      .trim();

    const raw = toRaw([
      row.date,
      row.time,
      description,
      row.money.operation ?? null,
      row.currency ?? null,
      row.money.card ?? null,
      row.money.fee ?? null,
      row.money.balance ?? null,
    ]);

    const outcome = rowOutcome(row.rowNumber, raw, () => {
      if (!row.time) throw new RowError("invalid_date", "The time of the operation is missing");

      const occurredAt = parseDateTimeCell(`${row.date} ${row.time}`, {
        format: "DD.MM.YYYY",
        timeZone: PRIVATBANK_TIME_ZONE,
      });

      if (row.money.card === undefined) {
        throw new RowError("invalid_amount", "The amount in the card currency is missing");
      }

      const cardAmount = parseAmountCell(row.money.card, ",");
      const operationCurrency = parseCurrencyCell(row.currency ?? accountCurrency);
      const cardCurrency = parseCurrencyCell(accountCurrency);

      // Same rule as the XLSX: the card amount is what the balance really changed by (the
      // operation amount of an incoming transfer is before the fee); in another currency
      // the operation amount and currency are the original ones, signed like the card amount.
      let currency = cardCurrency;
      let amount = cardAmount;

      if (operationCurrency !== cardCurrency && row.money.operation !== undefined) {
        currency = operationCurrency;
        amount = parseAmountCell(row.money.operation, ",")
          .abs()
          .times(cardAmount.isNegative() ? -1 : 1);
      }

      return toNormalizedTransaction({
        occurredAt,
        amount: cardAmount.isZero() ? new Decimal(0) : amount,
        currency,
        settlementAmount: cardAmount,
        settlementCurrency: cardCurrency,
        walletCurrency: context.walletCurrency,
        description,
      });
    });

    if (outcome.kind === "transaction" && row.money.balance !== undefined) {
      try {
        outcome.balanceAfter = parseAmountCell(row.money.balance, ",").toString();
      } catch {
        // The balance is only used to work out the opening one.
      }
    }

    outcomes.push(outcome);
  }

  return outcomes;
}
