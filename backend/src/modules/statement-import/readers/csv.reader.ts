import { StatementFileError, type Cell, type Grid } from "../types.js";

import { MAX_COLUMNS, MAX_ROWS } from "./limits.js";

const DELIMITERS = [",", ";", "\t"] as const;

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

export function detectDelimiter(text: string): string {
  const counts = new Map<string, number[]>(DELIMITERS.map((delimiter) => [delimiter, []]));

  let line = new Map<string, number>();

  let inQuotes = false;
  let lines = 0;

  for (let index = 0; index < text.length && lines < 50; index++) {
    const char = text[index] as string;

    if (char === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[index + 1] === "\n") index++;

      for (const delimiter of DELIMITERS) counts.get(delimiter)?.push(line.get(delimiter) ?? 0);

      line = new Map();
      lines++;
    } else if (!inQuotes && (DELIMITERS as readonly string[]).includes(char)) {
      line.set(char, (line.get(char) ?? 0) + 1);
    }
  }

  let best: string = ",";
  let bestScore = 0;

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

export function parseCsv(text: string, delimiter = detectDelimiter(text)): Grid {
  const rows: Grid = [];

  let row: Cell[] = [];
  let field = "";
  let inQuotes = false;
  let quoted = false;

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

  for (let index = 0; index < text.length; index++) {
    const char = text[index] as string;

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          inQuotes = false;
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
    } else {
      field += char;
    }
  }

  if (inQuotes) throw new StatementFileError("malformed_csv", "A quoted field is never closed");

  if (field !== "" || row.length > 0 || quoted) endRow();

  return rows;
}

export function readCsv(bytes: Uint8Array): Grid {
  return parseCsv(decodeCsv(bytes));
}
