import { describe, expect, it } from "vitest";

import { rejectBadCsvRows } from "./csv-rows.js";
import { genericMappingSchema } from "./parsers/generic.mapping.js";
import { createGenericParser } from "./parsers/generic.parser.js";
import { parseCsvContent } from "./readers/csv.reader.js";

const parser = createGenericParser(
  genericMappingSchema.parse({
    date: "Date",
    date_format: "ISO",
    description: "Text",
    amount: "Amount",
  }),
);

const read = (text: string) => {
  const content = parseCsvContent(text, ",");

  return rejectBadCsvRows(parser.parse(content.grid, { walletCurrency: "UAH" }), content, 1);
};

describe("bad CSV rows", () => {
  it("are errors on their own, and the rows around them are read", () => {
    const outcomes = read(
      [
        "Date,Text,Amount",
        "2026-12-01,Shop 1, 5,-50",
        '2026-12-02,"Cafe,-20',
        "2026-12-03,Bus,-8,",
      ].join("\n"),
    );

    expect(
      outcomes.map((row) => [row.rowNumber, row.kind === "transaction" ? "ok" : row.code]),
    ).toEqual([
      [2, "column_count"],
      [3, "broken_quote"],
      [4, "ok"],
    ]);
  });

  it("fail the file when the header is the broken one", () => {
    expect(() => read('Date,"Text,Amount\n2026-12-01,a,-1')).toThrowError(/header/);
  });

  it("name the columns that are there when a mapped one is not", () => {
    expect(() => read("Day,Text,Sum\n2026-12-01,a,-1")).toThrowError(
      /Found columns: Day \| Text \| Sum$/,
    );
  });
});
