import { StatementFileError, type Grid, type PdfCell, type PdfLine } from "../types.js";

import { headerScore, signatureOf, startsWithDate } from "./header.js";

// Lines of one operation or of one header stand this close together, in points.
const NEAR = 30;

// A header may be wrapped onto a second and a third line.
const HEADER_EXTRA_LINES = 2;

// How far below a header its first operation may start.
const LOOK_AHEAD = 6;

export interface PdfTable {
  /** 1-based number of the header among the text lines of the file. */
  headerLine: number;
  columns: string[];
  /** The header and then one row for each operation. */
  grid: Grid;
}

interface Column {
  x0: number;
  x1: number;
}

function columnOf(cell: PdfCell, columns: readonly Column[]): number {
  const overlapping = columns.findIndex((column) => cell.x0 < column.x1 && cell.x1 > column.x0);

  if (overlapping >= 0) return overlapping;

  const gaps = columns.map((column) => Math.max(column.x0 - cell.x1, cell.x0 - column.x1));

  return gaps.indexOf(Math.min(...gaps));
}

const near = (above: PdfLine, below: PdfLine) =>
  above.page === below.page && Math.abs((above.y ?? 0) - (below.y ?? 0)) <= NEAR;

const hasDate = (line: PdfLine) => line.cells.some((cell) => startsWithDate(cell.text));

function findHeader(lines: readonly PdfLine[], known: ReadonlySet<string>): number {
  // A header the user has confirmed before is found even when its words are not in the dictionary.
  const saved = lines.findIndex((line) =>
    known.has(signatureOf(line.cells.map((cell) => cell.text))),
  );

  if (saved >= 0) return saved;

  let best = -1;
  let bestScore = 0;

  for (const [index, line] of lines.entries()) {
    const score = headerScore(line);

    if (score > bestScore && lines.slice(index + 1, index + 1 + LOOK_AHEAD).some(hasDate)) {
      best = index;
      bestScore = score;
    }
  }

  return best;
}

const TIME = /^\d{1,2}:\d{2}(:\d{2})?$/;

/** Writes a date in one of the forms the generic parser reads. */
function cleanDate(text: string): string {
  return text
    .replace(
      /(\d{4}-\d{1,2}-\d{1,2})|(\d{1,2})([./-])(\d{1,2})\3(\d{4}|\d{2})(?!\d)/,
      (...match) => {
        const [whole, iso, first, separator, second, year] = match as string[];

        if (iso) return whole as string;

        const mark = separator === "/" ? "/" : ".";

        return `${first}${mark}${second}${mark}${year?.length === 2 ? `20${year}` : year}`;
      },
    )
    .replace(/[,|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reads the table of operations of an unknown layout: the header gives the columns, a line with a
 * date starts an operation and the close lines below it continue its texts.
 */
export function readTable(
  lines: readonly PdfLine[],
  options: {
    headerLine?: number | undefined;
    known?: ReadonlySet<string>;
    descriptionColumns?: (names: string[]) => number[];
  } = {},
): PdfTable {
  if (lines.length === 0) {
    throw new StatementFileError(
      "pdf_no_text",
      "The PDF has no text, it looks like a scan or a photo. Those cannot be read: export the statement from the bank as a text PDF, CSV or XLSX",
    );
  }

  const header = options.headerLine
    ? options.headerLine - 1
    : findHeader(lines, options.known ?? new Set());

  const headerCells = lines[header]?.cells;

  if (!headerCells) {
    throw new StatementFileError(
      "layout_not_recognized",
      "The header of the table of operations was not found. Choose its line",
    );
  }

  const columns = headerCells.map((cell) => ({ x0: cell.x0, x1: cell.x1 }));
  const names = headerCells.map((cell) => cell.text);

  let start = header + 1;

  while (
    start <= header + HEADER_EXTRA_LINES &&
    lines[start] &&
    !hasDate(lines[start] as PdfLine) &&
    near(lines[start - 1] as PdfLine, lines[start] as PdfLine)
  ) {
    for (const cell of (lines[start] as PdfLine).cells) {
      const index = columnOf(cell, columns);

      names[index] = `${names[index]} ${cell.text}`;
    }

    start++;
  }

  const texts = new Set(options.descriptionColumns?.(names) ?? names.map((_, index) => index));

  const rows: string[][] = [];

  let previous: PdfLine | undefined;

  for (const line of lines.slice(start)) {
    const placed = line.cells.map((cell) => [columnOf(cell, columns), cell.text] as const);

    if (hasDate(line)) {
      const row = names.map(() => "");

      for (const [index, text] of placed) row[index] = row[index] ? `${row[index]} ${text}` : text;

      rows.push(row);
      previous = line;

      continue;
    }

    const row = rows.at(-1);

    if (!row || !previous || !near(previous, line)) continue;

    for (const [index, text] of placed) {
      // Only texts and the time under a date continue an operation: never a figure.
      const isTime = TIME.test(text) && startsWithDate(row[index] ?? "");

      if (isTime || texts.has(index)) row[index] = row[index] ? `${row[index]} ${text}` : text;
    }

    previous = line;
  }

  const dated = rows.map((row) =>
    row.map((text) => (startsWithDate(text) ? cleanDate(text) : text)),
  );

  return { headerLine: header + 1, columns: names, grid: [names, ...dated] };
}
