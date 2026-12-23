import type { CsvContent } from "./readers/csv.reader.js";
import { StatementFileError, toRaw, type RowOutcome } from "./types.js";
import { isEmptyCell } from "./values.js";

/**
 * Marks the rows of a CSV file that could not be split into columns properly as errors, whatever
 * the parser made of them: a value in a shifted column may look perfectly good.
 */
export function rejectBadCsvRows(
  outcomes: RowOutcome[],
  { grid, broken }: CsvContent,
  headerRow: number | undefined,
): RowOutcome[] {
  const byRow = new Map(outcomes.map((outcome) => [outcome.rowNumber, outcome]));

  const reject = (index: number, code: string, message: string) => {
    const raw = toRaw(grid[index] ?? []);

    byRow.set(index + 1, { kind: "error", rowNumber: index + 1, raw, code, message });
  };

  if (headerRow) {
    const width = grid[headerRow - 1]?.length ?? 0;

    for (let index = headerRow; index < grid.length; index++) {
      if (grid[index]?.slice(width).some((cell) => !isEmptyCell(cell))) {
        reject(index, "column_count", "The row has more values than the header has columns");
      }
    }
  }

  for (const index of broken) {
    if (headerRow && index < headerRow - 1) continue;

    if (headerRow && index === headerRow - 1) {
      throw new StatementFileError("malformed_csv", "A quoted field of the header is never closed");
    }

    reject(index, "broken_quote", "A quoted value of the row is never closed");
  }

  return [...byRow.values()].sort((a, b) => a.rowNumber - b.rowNumber);
}
