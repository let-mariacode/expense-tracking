import { describe, expect, it } from "vitest";
import { RowError } from "./types.js";
import { parseAmountCell, parseCurrencyCell, parseDateTimeCell, parseTimeOfDay } from "./values.js";
import { zonedTimeToUtc } from "./time-zone.js";
import { excelSerial } from "../../test/statement-fixtures.js";

const amount = (
  cell: Parameters<typeof parseAmountCell>[0],
  separator?: Parameters<typeof parseAmountCell>[1],
) => parseAmountCell(cell, separator).toFixed();

describe("parseAmountCell", () => {
  it("reads dot and comma decimals, signs and grouping", () => {
    expect(amount("-123.45")).toBe("-123.45");
    expect(amount("-123,45")).toBe("-123.45");
    expect(amount("+500")).toBe("500");
    expect(amount("500,00")).toBe("500");
    expect(amount("− 1 234,50")).toBe("-1234.5");
    expect(amount("1 234 567.89")).toBe("1234567.89");
    expect(amount("1,234.56")).toBe("1234.56");
    expect(amount("1.234,56")).toBe("1234.56");
    expect(amount("1,234,567")).toBe("1234567");
    expect(amount("0,5")).toBe("0.5");
    expect(amount(".5")).toBe("0.5");
  });

  it("does not turn a lone separator with three digits into thousands", () => {
    // 1.234 stays 1.234 (and fails the minor-units check later) instead of silently becoming 1234.
    expect(amount("1,234")).toBe("1.234");
    expect(amount("1.234")).toBe("1.234");
  });

  it("honours an explicit decimal separator", () => {
    expect(amount("1,234", ",")).toBe("1.234");
    expect(amount("1,234", ".")).toBe("1234");
    expect(amount("1.234", ".")).toBe("1.234");
  });

  it("takes numbers without floating-point noise", () => {
    expect(amount(-123.45)).toBe("-123.45");
    expect(amount(0.1 + 0.2)).toBe("0.3");
    expect(amount(1234567890.12)).toBe("1234567890.12");
    expect(amount(100)).toBe("100");
  });

  it.each([
    "",
    "abc",
    "12 UAH",
    "1.2.3,4",
    "--5",
    "5-",
    "1e5",
    "NaN",
    "Infinity",
    "0x10",
    ",",
    ".",
  ])("rejects %j", (text) => {
    expect(() => parseAmountCell(text)).toThrowError(RowError);
  });

  it("rejects an empty cell and non-finite numbers", () => {
    expect(() => parseAmountCell(null)).toThrowError(RowError);
    expect(() => parseAmountCell(Number.NaN)).toThrowError(RowError);
    expect(() => parseAmountCell(Number.POSITIVE_INFINITY)).toThrowError(RowError);
  });
});

describe("parseCurrencyCell", () => {
  it("uppercases and validates", () => {
    expect(parseCurrencyCell(" uah ")).toBe("UAH");
    expect(() => parseCurrencyCell("грн")).toThrowError(RowError);
    expect(() => parseCurrencyCell("ZZZ")).toThrowError(RowError);
    // Three minor digits do not fit the money columns.
    expect(() => parseCurrencyCell("KWD")).toThrowError(/not supported/);
  });
});

const kyiv = (
  cell: Parameters<typeof parseDateTimeCell>[0],
  format: Parameters<typeof parseDateTimeCell>[1]["format"],
) => parseDateTimeCell(cell, { format, timeZone: "Europe/Kyiv" }).toISOString();

describe("parseDateTimeCell", () => {
  it("reads Kyiv winter and summer time", () => {
    expect(kyiv("15.01.2026 10:30:15", "DD.MM.YYYY")).toBe("2026-01-15T08:30:15.000Z");
    expect(kyiv("15.07.2026 10:30", "DD.MM.YYYY")).toBe("2026-07-15T07:30:00.000Z");
    expect(kyiv("15.07.2026", "DD.MM.YYYY")).toBe("2026-07-14T21:00:00.000Z");
  });

  it("reads Excel date serials, with the time as the fraction of the day", () => {
    expect(kyiv(excelSerial(2026, 11, 3, 14, 5, 9), "DD.MM.YYYY")).toBe("2026-11-03T12:05:09.000Z");
    expect(kyiv(excelSerial(2026, 11, 3), "DD.MM.YYYY")).toBe("2026-11-02T22:00:00.000Z");
  });

  it("reads the other formats", () => {
    expect(kyiv("2026-11-03 14:05:09", "ISO")).toBe("2026-11-03T12:05:09.000Z");
    expect(kyiv("2026-11-03T14:05", "ISO")).toBe("2026-11-03T12:05:00.000Z");
    expect(kyiv("03/11/2026 14:05", "DD/MM/YYYY")).toBe("2026-11-03T12:05:00.000Z");
    expect(kyiv("11/03/2026 14:05", "MM/DD/YYYY")).toBe("2026-11-03T12:05:00.000Z");
  });

  it("uses the offset the text carries over the time zone", () => {
    expect(kyiv("2026-11-03T14:05:09Z", "ISO")).toBe("2026-11-03T14:05:09.000Z");
    expect(kyiv("2026-11-03T14:05:09+02:00", "ISO")).toBe("2026-11-03T12:05:09.000Z");
    expect(kyiv("2026-11-03T14:05:09-0530", "ISO")).toBe("2026-11-03T19:35:09.000Z");
  });

  it.each([
    ["31.02.2026 10:00", "DD.MM.YYYY"],
    ["29.02.2026", "DD.MM.YYYY"],
    ["15.13.2026", "DD.MM.YYYY"],
    ["15.01.2026 24:00", "DD.MM.YYYY"],
    ["15.01.2026 10:60", "DD.MM.YYYY"],
    ["2026-11-03", "DD.MM.YYYY"],
    ["15.01.1899", "DD.MM.YYYY"],
    ["15.01.2101", "DD.MM.YYYY"],
    ["", "DD.MM.YYYY"],
    ["yesterday", "ISO"],
  ] as const)("rejects %j as %s", (text, format) => {
    expect(() => kyiv(text, format)).toThrowError(RowError);
  });

  it("accepts a leap day", () => {
    expect(kyiv("29.02.2028", "DD.MM.YYYY")).toBe("2028-02-28T22:00:00.000Z");
  });

  it("rejects absurd serials", () => {
    expect(() => kyiv(0, "ISO")).toThrowError(RowError);
    expect(() => kyiv(-5, "ISO")).toThrowError(RowError);
    expect(() => kyiv(9_999_999, "ISO")).toThrowError(RowError);
  });
});

describe("zonedTimeToUtc around clock changes", () => {
  const local = (month: number, day: number, hour: number, minute = 0) => ({
    year: 2026,
    month,
    day,
    hour,
    minute,
    second: 0,
  });

  it("reads a time that happens twice as its first occurrence", () => {
    // Kyiv clocks go back on 2026-10-25 at 04:00 (summer, +03:00) to 03:00 (winter, +02:00).
    expect(zonedTimeToUtc(local(10, 25, 3, 30), "Europe/Kyiv").toISOString()).toBe(
      "2026-10-25T00:30:00.000Z",
    );
    expect(zonedTimeToUtc(local(10, 25, 4, 0), "Europe/Kyiv").toISOString()).toBe(
      "2026-10-25T02:00:00.000Z",
    );
  });

  it("puts a time that never happens just after the gap", () => {
    // Clocks go forward on 2026-03-29 at 03:00 to 04:00: 03:30 does not exist.
    expect(zonedTimeToUtc(local(3, 29, 3, 30), "Europe/Kyiv").toISOString()).toBe(
      "2026-03-29T01:30:00.000Z",
    );
    expect(zonedTimeToUtc(local(3, 29, 2, 59), "Europe/Kyiv").toISOString()).toBe(
      "2026-03-29T00:59:00.000Z",
    );
    expect(zonedTimeToUtc(local(3, 29, 4, 0), "Europe/Kyiv").toISOString()).toBe(
      "2026-03-29T01:00:00.000Z",
    );
  });

  it("works for UTC", () => {
    expect(zonedTimeToUtc(local(5, 5, 12), "UTC").toISOString()).toBe("2026-05-05T12:00:00.000Z");
  });
});

describe("parseTimeOfDay", () => {
  it("reads text and day fractions", () => {
    expect(parseTimeOfDay("14:05")).toBe(14 * 3600 + 5 * 60);
    expect(parseTimeOfDay("14:05:09")).toBe(14 * 3600 + 5 * 60 + 9);
    expect(parseTimeOfDay(0.5)).toBe(12 * 3600);
    expect(() => parseTimeOfDay("25:00")).toThrowError(RowError);
    expect(() => parseTimeOfDay("noon")).toThrowError(RowError);
  });
});
