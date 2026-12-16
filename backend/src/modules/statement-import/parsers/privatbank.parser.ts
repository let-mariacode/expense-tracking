import { Decimal } from "../../../shared/money/decimal.js";
import { normalizeText } from "../../../shared/text/normalize.js";
import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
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
