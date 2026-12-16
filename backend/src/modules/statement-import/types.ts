import type { RawCell } from "../../infrastructure/database/schema/index.js";

/** One spreadsheet cell as read from a file. Money is converted by the parsers, never here. */
export type Cell = string | number | boolean | null;

/** Rows of a sheet; index 0 is row 1 of the file. Missing rows and cells are empty. */
export type Grid = Cell[][];

/**
 * What every parser produces for a transaction, whatever the bank format:
 * the common input of the ingest pipeline. Amounts are signed decimal strings
 * with the currency's minor units (negative is money out).
 */
export interface NormalizedTransaction {
  occurredAt: Date;
  /** What the purchase was made in. */
  amount: string;
  currency: string;
  /** What the wallet was charged or credited; always in the wallet's currency. */
  settlementAmount: string;
  /** Exactly as in the file (trimmed), never normalized. */
  description: string;
  /** The bank's own transaction id, when the format has one. */
  providerTransactionId?: string | undefined;
}

export type RowOutcome =
  | {
      kind: "transaction";
      rowNumber: number;
      transaction: NormalizedTransaction;
      raw: RawCell[];
      /**
       * The wallet's balance after this transaction, as the statement shows it
       * (when the format has such a column and the cell is usable). Used to
       * work out the balance before the statement.
       */
      balanceAfter?: string | undefined;
    }
  | { kind: "skipped"; rowNumber: number; code: string; message: string; raw: RawCell[] }
  | { kind: "error"; rowNumber: number; code: string; message: string; raw: RawCell[] };

/** A piece of text of a PDF page, with where it sits (PDF units, x grows to the right). */
export interface PdfCell {
  text: string;
  x0: number;
  x1: number;
}

/** A line of a PDF page: cells left to right; lines top to bottom, page after page. */
export interface PdfLine {
  page: number;
  /** Baseline of the line (PDF units, y grows upwards); lets a parser tell how far apart lines are. */
  y?: number;
  cells: PdfCell[];
}

export interface ParseContext {
  walletCurrency: string;
}

/** One parser per bank format (strategy pattern). */
export interface StatementParser {
  /** Throws StatementFileError when the whole file is unusable. */
  parse(grid: Grid, context: ParseContext): RowOutcome[];
  /** Only the formats that come as a PDF: reads the lines of the PDF text. */
  parsePdf?(lines: PdfLine[], context: ParseContext): RowOutcome[];
}

/** A file-level failure: the import fails as a whole (unreadable file, wrong format). */
export class StatementFileError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);

    this.name = "StatementFileError";
  }
}

/** A row-level failure. It fails only that row. */
export class RowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);

    this.name = "RowError";
  }
}

/** A row that is read but is not a transaction to import. */
export class RowSkip extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);

    this.name = "RowSkip";
  }
}

export const toRaw = (row: Cell[]): RawCell[] => row.map((cell) => cell ?? null);
