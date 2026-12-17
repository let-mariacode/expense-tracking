import type { RawCell } from "../../infrastructure/database/schema/index.js";

export type Cell = string | number | boolean | null;

export type Grid = Cell[][];

export interface NormalizedTransaction {
  occurredAt: Date;
  amount: string;
  currency: string;
  settlementAmount: string;
  description: string;
  providerTransactionId?: string | undefined;
}

export type RowOutcome =
  | {
      kind: "transaction";
      rowNumber: number;
      transaction: NormalizedTransaction;
      raw: RawCell[];
      balanceAfter?: string | undefined;
    }
  | { kind: "skipped"; rowNumber: number; code: string; message: string; raw: RawCell[] }
  | { kind: "error"; rowNumber: number; code: string; message: string; raw: RawCell[] };

export interface PdfCell {
  text: string;
  x0: number;
  x1: number;
}

export interface PdfLine {
  page: number;
  y?: number;
  cells: PdfCell[];
}

export interface ParseContext {
  walletCurrency: string;
}

export interface StatementParser {
  parse(grid: Grid, context: ParseContext): RowOutcome[];
  parsePdf?(lines: PdfLine[], context: ParseContext): RowOutcome[];
}

export class StatementFileError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);

    this.name = "StatementFileError";
  }
}

export class RowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);

    this.name = "RowError";
  }
}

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
