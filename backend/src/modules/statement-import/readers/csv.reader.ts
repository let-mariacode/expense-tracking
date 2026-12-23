import { StatementFileError, type Cell, type Grid } from "../types.js";

import { MAX_COLUMNS, MAX_ROWS } from "./limits.js";

const DELIMITERS = [",", ";", "\t"] as const;

/** More rows with a stray quote than this, and the file is not worth reading row by row. */
const MAX_BROKEN_ROWS = 20;

export interface CsvContent {
  grid: Grid;
  /** Indexes of the rows with a quote that does not close; each holds its line as one cell. */
  broken: number[];
}

export function decodeCsv(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder("utf-16le").decode(bytes.subarray(2));

  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder("utf-16be").decode(bytes.subarray(2));

  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;

  const body = bytes.subarray(start);

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1251").decode(body);
  }
}

/**
 * The separator of the header row, when its number is known: data rows may hold more decimal commas
 * than separators. Otherwise the one that splits most rows into the same number of fields.
 */
export function detectDelimiter(text: string, headerRow?: number): string {
  const counts = new Map<string, number[]>(DELIMITERS.map((delimiter) => [delimiter, []]));

  let line = new Map<string, number>();

  let inQuotes = false;
  let lines = 0;

  const limit = Math.max(50, headerRow ?? 0);

  const endLine = () => {
    for (const delimiter of DELIMITERS) counts.get(delimiter)?.push(line.get(delimiter) ?? 0);

    line = new Map();
    lines++;
  };

  for (let index = 0; index < text.length && lines < limit; index++) {
    const char = text[index] as string;

    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[index + 1] === "\n") index++;

      endLine();
    } else if (!inQuotes && (DELIMITERS as readonly string[]).includes(char)) {
      line.set(char, (line.get(char) ?? 0) + 1);
    }
  }

  if (line.size > 0) endLine();

  let best: string = ",";
  let bestScore = 0;

  if (headerRow) {
    for (const delimiter of DELIMITERS) {
      const count = counts.get(delimiter)?.[headerRow - 1] ?? 0;

      if (count > bestScore) {
        best = delimiter;
        bestScore = count;
      }
    }

    if (bestScore > 0) return best;
  }

  for (const delimiter of DELIMITERS) {
    const perLine = (counts.get(delimiter) ?? []).filter((count) => count > 0);
    const frequency = new Map<number, number>();

    for (const count of perLine) frequency.set(count, (frequency.get(count) ?? 0) + 1);

    const score = Math.max(0, ...frequency.values());

    if (score > bestScore) {
      best = delimiter;
      bestScore = score;
    }
  }

  return best;
}

export function parseCsvContent(text: string, delimiter = detectDelimiter(text)): CsvContent {
  const rows: Grid = [];
  const broken: number[] = [];

  let row: Cell[] = [];
  let field = "";
  let inQuotes = false;
  let quoted = false;
  let rowStart = 0;

  const endField = () => {
    if (row.length < MAX_COLUMNS) row.push(quoted || field !== "" ? field : null);

    field = "";
    quoted = false;
  };

  const endRow = () => {
    endField();

    rows.push(row);

    if (rows.length > MAX_ROWS) {
      throw new StatementFileError("too_many_rows", `The file has more than ${MAX_ROWS} rows`);
    }

    row = [];
  };

  /** Keeps the first line of a broken row as it is and reads on from the next one. */
  const skipBrokenRow = (): number => {
    if (broken.length === MAX_BROKEN_ROWS) {
      throw new StatementFileError("malformed_csv", "Too many quoted fields are never closed");
    }

    const found = text.slice(rowStart).search(/[\r\n]/);
    const end = found < 0 ? text.length : rowStart + found;

    broken.push(rows.length);

    row = [];
    field = text.slice(rowStart, end);
    inQuotes = false;
    quoted = false;

    endRow();

    return text.startsWith("\r\n", end) ? end + 1 : end;
  };

  for (let index = 0; index < text.length || inQuotes; index++) {
    if (index >= text.length) {
      index = skipBrokenRow();
      rowStart = index + 1;

      continue;
    }

    const char = text[index] as string;

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          inQuotes = false;

          // A quoted value over several lines ends its field. If text follows, the quote that
          // opened it was a stray one, and it has swallowed the rows in between.
          const next = text[index + 1];

          if (
            next !== undefined &&
            next !== delimiter &&
            next !== "\n" &&
            next !== "\r" &&
            /[\r\n]/.test(field)
          ) {
            index = skipBrokenRow();
            rowStart = index + 1;
          }
        }
      } else {
        field += char;
      }

      continue;
    }

    if (char === '"' && field === "") {
      inQuotes = true;
      quoted = true;
    } else if (char === delimiter) {
      endField();
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;

      endRow();

      rowStart = index + 1;
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0 || quoted) endRow();

  return { grid: rows, broken };
}

export function parseCsv(text: string, delimiter?: string): Grid {
  return parseCsvContent(text, delimiter).grid;
}

export function readCsv(bytes: Uint8Array, headerRow?: number): CsvContent {
  const text = decodeCsv(bytes);

  return parseCsvContent(text, detectDelimiter(text, headerRow));
}
