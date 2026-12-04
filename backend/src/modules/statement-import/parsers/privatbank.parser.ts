import { Decimal } from "../../../shared/money/decimal.js";
import { normalizeText } from "../../../shared/text/normalize.js";
import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
  RowError,
  StatementFileError,
  toRaw,
  type Cell,
  type Grid,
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

/** Columns A to I of the PrivatBank card statement, in this order. */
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

  // The transaction columns are empty or repeat the card columns when the
  // purchase was made in the card's currency.
  const hasTransaction =
    !isEmptyCell(row[COLUMN.transactionAmount]) || !isEmptyCell(row[COLUMN.transactionCurrency]);

  let currency = cardCurrency;
  let amount = cardAmount;

  if (hasTransaction) {
    currency = isEmptyCell(row[COLUMN.transactionCurrency])
      ? cardCurrency
      : parseCurrencyCell(row[COLUMN.transactionCurrency]);

    const transactionAmount = isEmptyCell(row[COLUMN.transactionAmount])
      ? cardAmount
      : parseAmountCell(row[COLUMN.transactionAmount]);

    // Money out is negative in the card amount. The sign of the card amount
    // decides, in case the other column shows the magnitude only.
    amount =
      currency === cardCurrency
        ? transactionAmount
        : transactionAmount.abs().times(cardAmount.isNegative() ? -1 : 1);

    if (currency === cardCurrency && !transactionAmount.eq(cardAmount)) {
      throw new RowError(
        "amount_mismatch",
        "The amount in the transaction currency differs from the card amount in the same currency",
      );
    }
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

      outcomes.push(rowOutcome(index + 1, toRaw(row), () => parseRow(row, context.walletCurrency)));
    }

    return outcomes;
  },
};
