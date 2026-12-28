import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
  RowError,
  StatementFileError,
  toRaw,
  type Cell,
  type Grid,
  type ParseContext,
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

export const WISE_TIME_ZONE = "UTC";

const COLUMNS = {
  id: ["transferwise id", "wise id", "id"],
  date: ["date"],
  dateTime: ["date time"],
  amount: ["amount"],
  currency: ["currency"],
  description: ["description"],
  reference: ["payment reference"],
  exchangeFrom: ["exchange from"],
  exchangeTo: ["exchange to"],
  exchangeToAmount: ["exchange to amount"],
  merchant: ["merchant"],
  payee: ["payee name"],
  payer: ["payer name"],
  detailsType: ["transaction details type"],
} as const;

type ColumnKey = keyof typeof COLUMNS;

const REQUIRED: ColumnKey[] = ["date", "amount", "currency", "description"];

const HEADER_SEARCH_ROWS = 10;

const normalizeHeader = (cell: Cell | undefined) =>
  cellText(cell).toLowerCase().replace(/\s+/g, " ");

function findColumns(grid: Grid): {
  headerIndex: number;
  columns: Partial<Record<ColumnKey, number>>;
} {
  for (let index = 0; index < Math.min(grid.length, HEADER_SEARCH_ROWS); index++) {
    const names = (grid[index] ?? []).map(normalizeHeader);

    const columns: Partial<Record<ColumnKey, number>> = {};

    for (const key of Object.keys(COLUMNS) as ColumnKey[]) {
      const position = names.findIndex((name) =>
        (COLUMNS[key] as readonly string[]).includes(name),
      );

      if (position >= 0) columns[key] = position;
    }

    if (REQUIRED.every((key) => columns[key] !== undefined)) return { headerIndex: index, columns };
  }

  throw new StatementFileError(
    "layout_not_recognized",
    "Expected the Wise header row with the columns Date, Amount, Currency and Description",
  );
}

function wiseDateToIso(cell: Cell | undefined): Cell | undefined {
  if (typeof cell !== "string") return cell;

  const match = /^\s*(\d{1,2})-(\d{1,2})-(\d{4})(.*)$/.exec(cell);

  return match ? `${match[3]}-${match[2]}-${match[1]}${match[4]}` : cell;
}

function parseTable(grid: Grid, context: ParseContext): RowOutcome[] {
  const { headerIndex, columns } = findColumns(grid);

  const outcomes: RowOutcome[] = [];

  const at = (row: Cell[], key: ColumnKey): Cell | undefined => {
    const position = columns[key];

    return position === undefined ? undefined : row[position];
  };

  const idCounts = new Map<string, number>();

  for (let index = headerIndex + 1; index < grid.length; index++) {
    const id = cellText(at(grid[index] ?? [], "id"));

    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
  }

  for (let index = headerIndex + 1; index < grid.length; index++) {
    const row = grid[index] ?? [];

    if (row.every(isEmptyCell)) continue;

    outcomes.push(
      rowOutcome(index + 1, toRaw(row), () => {
        const currency = parseCurrencyCell(at(row, "currency"));
        const settlement = parseAmountCell(at(row, "amount"), ".");

        const dateTime = at(row, "dateTime");

        const occurredAt = parseDateTimeCell(
          wiseDateToIso(isEmptyCell(dateTime) ? at(row, "date") : dateTime),
          { format: "ISO", timeZone: WISE_TIME_ZONE },
        );

        let amount = settlement;
        let purchaseCurrency = currency;

        const exchangeTo = cellText(at(row, "exchangeTo")).toUpperCase();
        const exchangeFrom = cellText(at(row, "exchangeFrom")).toUpperCase();
        const exchangeAmount = at(row, "exchangeToAmount");

        const isCard =
          /^card/i.test(cellText(at(row, "id"))) || /card/i.test(cellText(at(row, "detailsType")));

        if (
          isCard &&
          exchangeTo &&
          exchangeTo !== currency &&
          (!exchangeFrom || exchangeFrom === currency) &&
          !isEmptyCell(exchangeAmount)
        ) {
          purchaseCurrency = parseCurrencyCell(exchangeTo);

          const magnitude = parseAmountCell(exchangeAmount, ".").abs();

          amount = settlement.isNegative() ? magnitude.negated() : magnitude;
        }

        const description =
          cellText(at(row, "description")) ||
          cellText(at(row, "merchant")) ||
          cellText(at(row, settlement.isNegative() ? "payee" : "payer")) ||
          cellText(at(row, "reference"));

        const id = cellText(at(row, "id"));

        return toNormalizedTransaction({
          occurredAt,
          amount,
          currency: purchaseCurrency,
          settlementAmount: settlement,
          settlementCurrency: currency,
          walletCurrency: context.walletCurrency,
          description,
          providerTransactionId: id && idCounts.get(id) === 1 ? id : undefined,
        });
      }),
    );
  }

  return outcomes;
}

const MONTHS: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
  січня: 1,
  лютого: 2,
  березня: 3,
  квітня: 4,
  травня: 5,
  червня: 6,
  липня: 7,
  серпня: 8,
  вересня: 9,
  жовтня: 10,
  листопада: 11,
  грудня: 12,
  января: 1,
  февраля: 2,
  марта: 3,
  апреля: 4,
  мая: 5,
  июня: 6,
  июля: 7,
  августа: 8,
  сентября: 9,
  октября: 10,
  ноября: 11,
  декабря: 12,
};

const DATE_LINE = /^(\d{1,2})\s+(\p{L}+)\.?,?\s+(\d{4})$/u;

const AMOUNT_TEXT = /^([+\-−]?\s*\d[\d\s.,  ]*)(?:\s+([A-Z]{3}))?$/;

const joinCells = (line: PdfLine) =>
  line.cells
    .map((cell) => cell.text)
    .join(" ")
    .trim();

function parseDateLine(text: string): Date | undefined {
  const match = DATE_LINE.exec(text);

  if (!match) return undefined;

  const month = MONTHS[(match[2] ?? "").toLowerCase()];

  const day = Number(match[1]);
  const year = Number(match[3]);

  if (!month || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return undefined;

  return new Date(Date.UTC(year, month - 1, day, 12));
}

interface AmountColumns {
  incoming: number;
  outgoing: number;
  balance: number;
}

const centre = (cell: { x0: number; x1: number }) => (cell.x0 + cell.x1) / 2;

function findHeader(lines: PdfLine[]): { index: number; columns: AmountColumns } | undefined {
  for (const [index, line] of lines.entries()) {
    const [description, incoming, outgoing, balance] = line.cells;

    if (
      line.cells.length === 4 &&
      description &&
      incoming &&
      outgoing &&
      balance &&
      /^(description|опис)$/i.test(description.text) &&
      description.x1 < incoming.x0
    ) {
      return {
        index,
        columns: {
          incoming: centre(incoming),
          outgoing: centre(outgoing),
          balance: centre(balance),
        },
      };
    }
  }

  return undefined;
}

interface Block {
  rowNumber: number;
  text: string[];
  incoming?: string;
  outgoing?: string;
  balance?: string;
  currency?: string;
  date?: Date;
}

function parsePdfLines(lines: PdfLine[], context: ParseContext): RowOutcome[] {
  const header = findHeader(lines);

  if (!header) {
    throw new StatementFileError(
      "layout_not_recognized",
      "Expected the Wise table header (Description, Incoming, Outgoing, Amount) in the PDF",
    );
  }

  const { columns } = header;

  const statementCurrency = lines
    .slice(0, header.index + 1)
    .map((line) => /\b([A-Z]{3})\s+statement\b/i.exec(joinCells(line))?.[1]?.toUpperCase())
    .find((value) => value !== undefined);

  const outcomes: RowOutcome[] = [];

  let block: Block | undefined;

  let count = 0;

  const emit = (done: Block, closed: boolean) => {
    const raw = toRaw([
      done.text.join(" "),
      done.incoming ?? null,
      done.outgoing ?? null,
      done.balance ?? null,
    ]);

    outcomes.push(
      rowOutcome(done.rowNumber, raw, () => {
        if (!closed || !done.date) {
          throw new RowError("invalid_date", "The transaction has no date line after it");
        }

        const flow = done.incoming ?? done.outgoing ?? "";

        const currency = parseCurrencyCell(
          done.currency ?? statementCurrency ?? context.walletCurrency,
        );

        const magnitude = parseAmountCell(flow, ".").abs();

        const amount = done.incoming !== undefined ? magnitude : magnitude.negated();

        const idText = done.text.join(" ");

        const id = /Transaction:\s*([A-Za-z0-9_-]+)/.exec(idText)?.[1];

        const description = done.text
          .join(" ")
          .replace(/Transaction:\s*[A-Za-z0-9_-]+/, "")
          .replace(/\s+/g, " ")
          .trim();

        return toNormalizedTransaction({
          occurredAt: done.date,
          amount,
          currency,
          settlementAmount: amount,
          settlementCurrency: currency,
          walletCurrency: context.walletCurrency,
          description,
          providerTransactionId: id,
        });
      }),
    );
  };

  for (const line of lines.slice(header.index + 1)) {
    const text = joinCells(line);

    if (text === "" || findHeader([line]) || /^(page|стор\w*)\s+\d+/i.test(text)) continue;

    const date = parseDateLine(text);

    if (date) {
      if (block) {
        block.date = date;

        emit(block, true);

        block = undefined;
      }

      continue;
    }

    const money: { column: keyof AmountColumns; text: string; currency?: string }[] = [];
    const words: string[] = [];

    for (const cell of line.cells) {
      const amount = AMOUNT_TEXT.exec(cell.text);

      if (
        amount &&
        /\d[.,]\d{1,3}$/.test((amount[1] ?? "").trim()) &&
        centre(cell) > columns.incoming - 60
      ) {
        const nearest = (Object.keys(columns) as (keyof AmountColumns)[]).reduce((best, key) =>
          Math.abs(centre(cell) - columns[key]) < Math.abs(centre(cell) - columns[best])
            ? key
            : best,
        );

        money.push({
          column: nearest,
          text: (amount[1] ?? "").trim(),
          ...(amount[2] ? { currency: amount[2] } : {}),
        });
      } else {
        words.push(cell.text);
      }
    }

    const flows = money.filter((entry) => entry.column !== "balance");

    if (flows.length === 1) {
      if (block) emit(block, false);

      const flow = flows[0] as (typeof money)[number];

      const balance = money.find((entry) => entry.column === "balance");

      block = {
        rowNumber: ++count,
        text: words,
        ...(flow.column === "incoming" ? { incoming: flow.text } : { outgoing: flow.text }),
        ...(balance ? { balance: balance.text } : {}),
        ...(flow.currency ? { currency: flow.currency } : {}),
      };
    } else if (block) {
      block.text.push(...words);
    }
  }

  if (block) emit(block, false);

  return outcomes;
}

export const wiseParser: StatementParser = {
  parse: parseTable,
  parsePdf: parsePdfLines,
};
