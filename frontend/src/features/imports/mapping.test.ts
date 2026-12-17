import { describe, expect, it } from "vitest";

import { buildMapping, columnRef, emptyMappingForm, type MappingForm } from "./mapping.ts";

const form = (changes: Partial<MappingForm> = {}): MappingForm => ({
  ...emptyMappingForm,
  date: "Date",
  amount: "Sum",
  ...changes,
});

describe("columnRef", () => {
  it("reads numbers as positions and anything else as a header text", () => {
    expect(columnRef("3")).toBe(3);
    expect(columnRef(" Amount ")).toBe("Amount");
    expect(columnRef("2026")).toBe("2026");
    expect(columnRef("  ")).toBeUndefined();
  });
});

describe("buildMapping", () => {
  it("builds the mapping of a single signed amount column", () => {
    expect(buildMapping(form({ description: "Note", invertSign: true }))).toEqual({
      ok: true,
      mapping: {
        header_row: 1,
        date: "Date",
        date_format: "ISO",
        time_zone: "Europe/Kyiv",
        decimal_separator: "auto",
        description: "Note",
        amount: "Sum",
        invert_sign: true,
      },
    });
  });

  it("builds the mapping of debit and credit columns, without a sign inversion", () => {
    const result = buildMapping(
      form({ amountMode: "split", amount: "", debit: "Out", credit: "In", invertSign: true }),
    );

    expect(result).toMatchObject({ ok: true, mapping: { debit: "Out", credit: "In" } });
    expect(result.ok && "amount" in result.mapping).toBe(false);
    expect(result.ok && "invert_sign" in result.mapping).toBe(false);
  });

  it("uses positions when the file has no header row", () => {
    expect(buildMapping(form({ headerRow: "0", date: "1", amount: "3" }))).toMatchObject({
      ok: true,
      mapping: { header_row: 0, date: 1, amount: 3 },
    });
  });

  it.each([
    [{ headerRow: "x" }, "imports.mapping.headerRowInvalid"],
    [{ headerRow: "101" }, "imports.mapping.headerRowInvalid"],
    [{ date: " " }, "imports.mapping.dateRequired"],
    [{ amount: "" }, "imports.mapping.amountRequired"],
    [{ amountMode: "split", debit: "Out", credit: "" }, "imports.mapping.debitCreditRequired"],
    [{ headerRow: "0" }, "imports.mapping.namesNeedHeader"],
    [{ timeZone: "+03:00" }, "imports.mapping.timeZoneInvalid"],
  ] as const)("rejects %j", (changes, error) => {
    expect(buildMapping(form(changes as Partial<MappingForm>))).toEqual({ ok: false, error });
  });
});
