import { Decimal } from "../../../shared/money/decimal.js";
import { toNormalizedTransaction, rowOutcome } from "../normalize.js";
import {
  RowError,
  RowSkip,
  StatementFileError,
  toRaw,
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

/** Columns of the Revolut CSV/Excel statement, in this order. */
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

/**
 * UNVERIFIED ASSUMPTION: the format description does not say which time zone
 * the statement times are in. They are read as Kyiv time, like the rest of the
 * application. Change it here if a real statement shows otherwise.
 */
export const REVOLUT_TIME_ZONE = "Europe/Kyiv";

/**
 * Revolut statement (CSV or Excel), per the description of the format from the
 * project owner; not yet checked against a real file. Row 1 is the header, the
 * transactions follow, and the column order never changes (the column names
 * may be translated, so they are not read).
 *
 * - Only COMPLETED rows are imported. PENDING, REVERTED and DECLINED rows are
 *   skipped (and listed as skipped); a pending payment is imported by a later
 *   statement, once it is completed.
 * - The date is the Completed Date, the day money actually moved (assumption).
 * - The amount is Amount minus Fee: the wallet balance after a row is the
 *   balance before it plus Amount minus Fee (assumption).
 * - The Currency is the currency of the account of the statement and must be
 *   the wallet's currency.
 */
export const revolutParser: StatementParser = {
  parse(grid: Grid, context): RowOutcome[] {
    const header = grid[0] ?? [];

    if (header.filter((cell) => !isEmptyCell(cell)).length < COLUMN_COUNT) {
      throw new StatementFileError(
        "layout_not_recognized",
        `Expected a header row with ${COLUMN_COUNT} columns (Type, Product, Started Date, Completed Date, Description, Amount, Fee, Currency, State, Balance)`,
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
            // A payment without a description is still told apart by its type.
            description: cellText(row[COLUMN.description]) || cellText(row[COLUMN.type]),
          });
        }),
      );
    }

    return outcomes;
  },
};
