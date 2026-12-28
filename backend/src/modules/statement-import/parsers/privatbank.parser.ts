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

const HEADER_SEARCH_ROWS = 30;

export const PRIVATBANK_TIME_ZONE = "Europe/Kyiv";

function isHeaderRow(row: Cell[]): boolean {
  const first = normalizeText(cellText(row[COLUMN.date]));

  if (!first.startsWith("дата")) return false;

  return normalizeText(cellText(row[COLUMN.cardAmount])).startsWith("сум");
}

function parseRow(row: Cell[], walletCurrency: string) {
  const cardCurrency = parseCurrencyCell(row[COLUMN.cardCurrency]);
  const cardAmount = parseAmountCell(row[COLUMN.cardAmount]);

  const occurredAt = parseDateTimeCell(row[COLUMN.date], {
    format: "DD.MM.YYYY",
    timeZone: PRIVATBANK_TIME_ZONE,
  });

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

function hasDate(row: Cell[]): boolean {
  try {
    parseDateTimeCell(row[COLUMN.date], { format: "DD.MM.YYYY", timeZone: PRIVATBANK_TIME_ZONE });

    return true;
  } catch {
    return false;
  }
}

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

const DATE_CELL = /^\d{2}\.\d{2}\.\d{4}$/;
const TIME_CELL = /^\d{2}:\d{2}$/;
const AMOUNT_CELL = /^[-−+]?\d[\d\s  ]*,\d{2}$/;
const CURRENCY_CELL = /^[A-Z]{3}$/;

const HEADER_WORD =
  /^(дата|операції|картки|валюті|сума( у)?|комісій|знижок|залишок після|картка\s*\/\s*рахунок|деталі операції)$/i;

const CONTINUATION_FACTOR = 1.35;

const centreOf = (cell: PdfCell) => (cell.x0 + cell.x1) / 2;

const MONEY_COLUMNS = ["operation", "card", "fee", "discount", "balance"] as const;

type MoneyColumn = (typeof MONEY_COLUMNS)[number];

interface PdfLayout {
  centres: number[];
  descriptionFrom: number;
  descriptionTo: number;
}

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
        descriptionFrom: card.x1 + (details.x0 - card.x1) * 0.4,
        descriptionTo: operation.x0,
      },
    };
  }

  return undefined;
}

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
  dateY: number;
  lineHeight: number;
  date: string;
  time: string;
  pieces: { y: number; x: number; text: string }[];
  money: Partial<Record<MoneyColumn, string>>;
  currency?: string;
  timeSeen?: boolean;
}

const lowestY = (row: PdfRow) =>
  Math.min(...row.pieces.map((piece) => piece.y), Number.POSITIVE_INFINITY);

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

      if (header && lines[header.index]?.page === page) {
        layout = header.layout;
      }
    }

    const cells = line.cells;
    const head = cells[0];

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
      } catch {}
    }

    outcomes.push(outcome);
  }

  return outcomes;
}
