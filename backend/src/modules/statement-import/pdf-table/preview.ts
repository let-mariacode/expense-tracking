import type { Database } from "../../../infrastructure/database/client.js";
import type { GenericMapping } from "../parsers/generic.mapping.js";
import type { PdfLine, RowOutcome } from "../types.js";

import { checkBalances, type BalanceCheck } from "./balance.js";
import { suggestMapping } from "./mapping.js";
import { findTable, parseTable } from "./read.js";
import { loadTemplates, templateSignature } from "./templates.js";

export const PREVIEW_ROWS = 20;

export const PREVIEW_LINES = 100;

export const PREVIEW_MISMATCHES = 100;

export interface PdfPreview {
  lines: string[][];
  headerLine: number | null;
  columns: string[];
  mapping: GenericMapping | null;
  templateUsed: boolean;
  rows: { rowNumber: number; cells: string[]; outcome: RowOutcome | undefined }[];
  totalRows: number;
  errorCount: number;
  balance: BalanceCheck;
}

export async function previewPdf(
  db: Database,
  input: {
    userId: string;
    walletCurrency: string;
    lines: PdfLine[];
    mapping?: GenericMapping | undefined;
    headerLine?: number | undefined;
  },
): Promise<PdfPreview> {
  const { userId, lines, walletCurrency } = input;

  const texts = lines.slice(0, PREVIEW_LINES).map((line) => line.cells.map((cell) => cell.text));

  const templates = await loadTemplates(db, userId);

  const headerLine = input.headerLine ?? input.mapping?.pdf_header_line;

  const empty = {
    lines: texts,
    headerLine: null,
    columns: [],
    mapping: null,
    templateUsed: false,
    rows: [],
    totalRows: 0,
    errorCount: 0,
    balance: { checked: 0, mismatches: [] },
  };

  let table;

  try {
    table = findTable(lines, {
      mapping: input.mapping,
      headerLine,
      known: new Set(templates.keys()),
    });
  } catch (err) {
    // Without a header the user picks its line among those returned; a scan has none to pick.
    if (lines.length > 0 && (err as { code?: string }).code === "layout_not_recognized") {
      return empty;
    }

    throw err;
  }

  const template = input.mapping ? undefined : templates.get(templateSignature(lines, table));

  const mapping = input.mapping ?? template ?? suggestMapping(table.grid);

  // A saved mapping may name the column of the texts, which the first reading did not know.
  if (template) table = findTable(lines, { mapping: template, headerLine: table.headerLine });

  let outcomes: RowOutcome[] = [];

  if (mapping) outcomes = parseTable(table, mapping, { walletCurrency });

  const outcomeOf = new Map(outcomes.map((outcome) => [outcome.rowNumber, outcome]));

  return {
    lines: texts,
    headerLine: table.headerLine,
    columns: table.columns,
    mapping: mapping ? { ...mapping, pdf_header_line: table.headerLine } : null,
    templateUsed: Boolean(template),
    rows: table.grid.slice(1, PREVIEW_ROWS + 1).map((cells, index) => ({
      rowNumber: index + 2,
      cells: cells.map(String),
      outcome: outcomeOf.get(index + 2),
    })),
    totalRows: table.grid.length - 1,
    errorCount: outcomes.filter((outcome) => outcome.kind === "error").length,
    balance: checkBalances(outcomes, walletCurrency),
  };
}
