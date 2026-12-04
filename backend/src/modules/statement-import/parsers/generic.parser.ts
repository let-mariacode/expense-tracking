import type { Decimal } from "../../../shared/money/decimal.js";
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
  parseTimeOfDay,
} from "../values.js";
import type { GenericMapping } from "./generic.mapping.js";

type ColumnRef = string | number;

/** Column index of a reference, or a file-level error when the header has no such column. */
function resolveColumn(ref: ColumnRef, header: Cell[] | undefined, field: string): number {
  if (typeof ref === "number") return ref - 1;

  const wanted = normalizeText(ref);
  const index = (header ?? []).findIndex((cell) => normalizeText(cellText(cell)) === wanted);

  if (index < 0) {
    throw new StatementFileError(
      "mapping_column_not_found",
      `The column "${ref}" (${field}) is not in the header row`,
    );
  }

  return index;
}

const at = (row: Cell[], index: number | undefined) =>
  index === undefined ? undefined : row[index];

/**
 * The generic format: the user says which column holds what. Used for banks
 * without a dedicated parser. The same rules as every other parser apply:
 * the amounts are decimal, the currency must be the wallet's (or the row must
 * say what the wallet was charged), and zero rows are skipped.
 */
export function createGenericParser(mapping: GenericMapping): StatementParser {
  return {
    parse(grid: Grid, context): RowOutcome[] {
      const header = mapping.header_row > 0 ? grid[mapping.header_row - 1] : undefined;

      if (mapping.header_row > 0 && !header) {
        throw new StatementFileError(
          "layout_not_recognized",
          `The file has no row ${mapping.header_row} for the header`,
        );
      }

      const column = (ref: ColumnRef | undefined, field: string) =>
        ref === undefined ? undefined : resolveColumn(ref, header, field);

      const columns = {
        date: column(mapping.date, "date") as number,
        time: column(mapping.time, "time"),
        description: column(mapping.description, "description"),
        amount: column(mapping.amount, "amount"),
        debit: column(mapping.debit, "debit"),
        credit: column(mapping.credit, "credit"),
        currency: column(mapping.currency, "currency"),
        settlement: column(mapping.settlement_amount, "settlement_amount"),
        externalId: column(mapping.external_id, "external_id"),
      };

      const outcomes: RowOutcome[] = [];

      for (let index = mapping.header_row; index < grid.length; index++) {
        const row = grid[index] ?? [];

        if (row.every(isEmptyCell)) continue;

        outcomes.push(
          rowOutcome(index + 1, toRaw(row), () => {
            const separator = mapping.decimal_separator;

            let occurredAt = parseDateTimeCell(row[columns.date], {
              format: mapping.date_format,
              timeZone: mapping.time_zone,
            });

            if (columns.time !== undefined && !isEmptyCell(row[columns.time])) {
              // A date column holding only the date, and a time column: add the time of day.
              occurredAt = new Date(
                occurredAt.getTime() + parseTimeOfDay(row[columns.time]) * 1000,
              );
            }

            const currency =
              columns.currency === undefined
                ? context.walletCurrency
                : parseCurrencyCell(at(row, columns.currency));

            let amount: Decimal;

            if (columns.amount !== undefined) {
              amount = parseAmountCell(row[columns.amount], separator);

              if (mapping.invert_sign) amount = amount.neg();
            } else {
              const debit = isEmptyCell(at(row, columns.debit))
                ? undefined
                : parseAmountCell(at(row, columns.debit), separator).abs();
              const credit = isEmptyCell(at(row, columns.credit))
                ? undefined
                : parseAmountCell(at(row, columns.credit), separator).abs();

              if (debit !== undefined && credit !== undefined) {
                throw new RowError("invalid_amount", "Both the debit and the credit are filled");
              }

              if (debit === undefined && credit === undefined)
                throw new RowError("invalid_amount", "The amount is empty");

              amount = debit ? debit.neg() : (credit as Decimal);
            }

            let settlementAmount = amount;
            let settlementCurrency = currency;

            if (currency !== context.walletCurrency) {
              if (columns.settlement === undefined || isEmptyCell(row[columns.settlement])) {
                throw new RowError(
                  "settlement_required",
                  `The row is in ${currency}, so the amount charged to the ${context.walletCurrency} wallet is needed`,
                );
              }

              settlementAmount = parseAmountCell(row[columns.settlement], separator);
              settlementCurrency = context.walletCurrency;

              // The settlement column follows the sign convention of the amount column.
              if (mapping.invert_sign) settlementAmount = settlementAmount.neg();
            } else if (columns.settlement !== undefined && !isEmptyCell(row[columns.settlement])) {
              const given = parseAmountCell(row[columns.settlement], separator);

              settlementAmount = mapping.invert_sign ? given.neg() : given;
            }

            return toNormalizedTransaction({
              occurredAt,
              amount,
              currency,
              settlementAmount,
              settlementCurrency,
              walletCurrency: context.walletCurrency,
              description: cellText(at(row, columns.description)),
              providerTransactionId: cellText(at(row, columns.externalId)) || undefined,
            });
          }),
        );
      }

      return outcomes;
    },
  };
}
