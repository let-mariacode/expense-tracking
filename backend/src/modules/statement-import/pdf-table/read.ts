import type { GenericMapping } from "../parsers/generic.mapping.js";
import { createGenericParser } from "../parsers/generic.parser.js";
import type { ParseContext, PdfLine, RowOutcome } from "../types.js";

import { roleOf } from "./header.js";
import { stripCurrency } from "./mapping.js";
import { readTable, type PdfTable } from "./table.js";

export function findTable(
  lines: readonly PdfLine[],
  options: {
    mapping?: GenericMapping | undefined;
    headerLine?: number | undefined;
    known?: ReadonlySet<string>;
  } = {},
): PdfTable {
  const { mapping, known } = options;

  return readTable(lines, {
    headerLine: options.headerLine ?? mapping?.pdf_header_line,
    ...(known ? { known } : {}),

    descriptionColumns(names) {
      const chosen = mapping?.description;

      return names.flatMap((name, index) => {
        const wanted =
          chosen === undefined
            ? roleOf(name) === "description"
            : chosen === index + 1 || chosen === name;

        return wanted ? [index] : [];
      });
    },
  });
}

export function parseTable(
  table: PdfTable,
  mapping: GenericMapping,
  context: ParseContext,
): RowOutcome[] {
  const grid = stripCurrency(table.grid, mapping, context.walletCurrency);

  return createGenericParser({ ...mapping, header_row: 1 }).parse(grid, context);
}
