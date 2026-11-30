import { describe, expect, it } from "vitest";
import {
  Decimal,
  fitsMoneyColumn,
  getIsoMinorUnits,
  getMinorUnits,
  hasValidMinorUnits,
  InvalidDecimalError,
  isDecimalString,
  isSupportedCurrency,
  MONEY_ROUNDING,
  MoneyPrecisionError,
  parseDecimal,
  roundMoney,
  serializeDecimal,
  serializeMoney,
  SUPPORTED_CURRENCIES,
  UnsupportedCurrencyError,
} from "./index.js";

describe("Decimal configuration", () => {
  it("adds without binary floating-point error", () => {
    expect(parseDecimal("0.1").plus(parseDecimal("0.2")).toString()).toBe("0.3");
  });

  it("keeps 34 significant digits on division", () => {
    expect(parseDecimal("1").div(parseDecimal("3")).toString()).toBe(
      "0.3333333333333333333333333333333333",
    );
  });

  it("never prints exponential notation", () => {
    expect(new Decimal("1e-20").toString()).toBe("0.00000000000000000001");
    expect(new Decimal("1e30").toString()).toBe("1000000000000000000000000000000");
  });

  it("does not change the global decimal.js configuration", async () => {
    const { Decimal: GlobalDecimal } = await import("decimal.js");

    expect(GlobalDecimal.precision).toBe(20);
    expect(Decimal.precision).toBe(34);
  });
});

describe("parseDecimal / isDecimalString", () => {
  it.each([
    "0",
    "-0",
    "12",
    "-12.5",
    "0.0001",
    "999999999999.99",
    "123456789012345678901234567890",
  ])("accepts %s", (input) => {
    expect(isDecimalString(input)).toBe(true);
    expect(parseDecimal(input).toFixed()).toBe(new Decimal(input).toFixed());
  });

  it.each([
    "",
    " 1",
    "1 ",
    "+1",
    "01",
    "1.",
    ".5",
    "1e5",
    "1E-2",
    "0x10",
    "NaN",
    "Infinity",
    "-Infinity",
    "1,000.00",
    "1_000",
    "--1",
    "1.2.3",
  ])("rejects %j", (input) => {
    expect(isDecimalString(input)).toBe(false);
    expect(() => parseDecimal(input)).toThrow(InvalidDecimalError);
  });

  it("rejects non-strings at runtime", () => {
    expect(isDecimalString(12.5)).toBe(false);
    expect(isDecimalString(null)).toBe(false);
  });

  it("rejects overlong input", () => {
    expect(isDecimalString("1".repeat(65))).toBe(false);
    expect(isDecimalString("1".repeat(64))).toBe(true);
  });
});

describe("serializeDecimal", () => {
  it("writes plain strings and drops trailing zeros", () => {
    expect(serializeDecimal(parseDecimal("1.50"))).toBe("1.5");
    expect(serializeDecimal(parseDecimal("-0.00000001"))).toBe("-0.00000001");
  });

  it("writes negative zero as 0", () => {
    expect(serializeDecimal(parseDecimal("-0"))).toBe("0");
    expect(serializeDecimal(parseDecimal("-0.00"))).toBe("0");
  });

  it("rejects non-finite values", () => {
    expect(() => serializeDecimal(new Decimal(Number.NaN))).toThrow(InvalidDecimalError);
    expect(() => serializeDecimal(new Decimal("Infinity"))).toThrow(InvalidDecimalError);
  });
});

describe("roundMoney", () => {
  it.each([
    // Ties go to the even neighbour.
    ["1.005", "UAH", "1"],
    ["1.015", "UAH", "1.02"],
    ["1.025", "UAH", "1.02"],
    ["1.035", "UAH", "1.04"],
    ["-1.005", "UAH", "-1"],
    ["-1.015", "UAH", "-1.02"],
    ["2.675", "USD", "2.68"],
    ["0.125", "EUR", "0.12"],
    ["0.135", "EUR", "0.14"],
    ["999999999999.985", "UAH", "999999999999.98"],
    ["999999999999.995", "UAH", "1000000000000"],
    ["0.5", "JPY", "0"],
    ["1.5", "JPY", "2"],
    ["2.5", "JPY", "2"],
    ["-2.5", "JPY", "-2"],
    ["-3.5", "JPY", "-4"],
    // Not a tie: ordinary nearest rounding.
    ["1.004", "UAH", "1"],
    ["1.0051", "UAH", "1.01"],
    ["-1.004", "UAH", "-1"],
    ["-1.0051", "UAH", "-1.01"],
    ["999999999999.994", "UAH", "999999999999.99"],
    ["0.49", "JPY", "0"],
    ["0.51", "JPY", "1"],
    ["1234.4999", "KRW", "1234"],
  ])("rounds %s %s to %s (half to even)", (input, currency, expected) => {
    expect(serializeDecimal(roundMoney(parseDecimal(input), currency))).toBe(expected);
  });

  it("uses banker's rounding for both money and division", () => {
    expect(MONEY_ROUNDING).toBe(Decimal.ROUND_HALF_EVEN);
    expect(Decimal.rounding).toBe(Decimal.ROUND_HALF_EVEN);
  });

  it("returns positive zero when a negative tie rounds to zero", () => {
    const rounded = roundMoney(parseDecimal("-0.5"), "JPY");

    expect(rounded.isZero()).toBe(true);
    expect(rounded.isNegative()).toBe(false);
    expect(serializeMoney(rounded, "JPY")).toBe("0");
  });

  it("returns positive zero when a small negative rounds to zero", () => {
    const rounded = roundMoney(parseDecimal("-0.004"), "UAH");

    expect(rounded.isZero()).toBe(true);
    expect(rounded.isNegative()).toBe(false);
    expect(serializeMoney(rounded, "UAH")).toBe("0.00");
  });

  it("rounds a repeating-decimal conversion result", () => {
    const converted = parseDecimal("100").div(parseDecimal("3"));

    expect(serializeMoney(roundMoney(converted, "UAH"), "UAH")).toBe("33.33");
    expect(serializeMoney(roundMoney(converted.neg(), "UAH"), "UAH")).toBe("-33.33");
  });

  it("refuses unsupported currencies", () => {
    expect(() => roundMoney(parseDecimal("1"), "KWD")).toThrow(UnsupportedCurrencyError);
    expect(() => roundMoney(parseDecimal("1"), "XYZ")).toThrow(UnsupportedCurrencyError);
  });
});

describe("serializeMoney", () => {
  it("pads to the currency's minor units", () => {
    expect(serializeMoney(parseDecimal("12.5"), "UAH")).toBe("12.50");
    expect(serializeMoney(parseDecimal("12"), "USD")).toBe("12.00");
    expect(serializeMoney(parseDecimal("0"), "EUR")).toBe("0.00");
    expect(serializeMoney(parseDecimal("-0"), "EUR")).toBe("0.00");
    expect(serializeMoney(parseDecimal("-7.1"), "EUR")).toBe("-7.10");
  });

  it("serializes zero-decimal currencies without a fraction", () => {
    expect(serializeMoney(parseDecimal("1200"), "JPY")).toBe("1200");
    // A DECIMAL(14, 2) column returns "1200.00" for a JPY amount.
    expect(serializeMoney(parseDecimal("1200.00"), "JPY")).toBe("1200");
  });

  it("never rounds silently", () => {
    expect(() => serializeMoney(parseDecimal("1.005"), "UAH")).toThrow(MoneyPrecisionError);
    expect(() => serializeMoney(parseDecimal("1.5"), "JPY")).toThrow(MoneyPrecisionError);
  });

  it("accepts the largest DECIMAL(14, 2) values and rejects larger ones", () => {
    expect(serializeMoney(parseDecimal("999999999999.99"), "UAH")).toBe("999999999999.99");
    expect(serializeMoney(parseDecimal("-999999999999.99"), "UAH")).toBe("-999999999999.99");
    expect(() => serializeMoney(parseDecimal("1000000000000"), "UAH")).toThrow(MoneyPrecisionError);
  });
});

describe("money column checks", () => {
  it("fitsMoneyColumn checks scale and range", () => {
    expect(fitsMoneyColumn(parseDecimal("-999999999999.99"))).toBe(true);
    expect(fitsMoneyColumn(parseDecimal("0.001"))).toBe(false);
    expect(fitsMoneyColumn(parseDecimal("1000000000000.00"))).toBe(false);
    expect(fitsMoneyColumn(new Decimal(Number.NaN))).toBe(false);
  });

  it("hasValidMinorUnits checks against the currency", () => {
    expect(hasValidMinorUnits(parseDecimal("1.25"), "UAH")).toBe(true);
    expect(hasValidMinorUnits(parseDecimal("1.25"), "JPY")).toBe(false);
    expect(hasValidMinorUnits(parseDecimal("1.00"), "JPY")).toBe(true);
  });
});

describe("currency minor units", () => {
  it.each([
    ["UAH", 2],
    ["USD", 2],
    ["EUR", 2],
    ["HUF", 2],
    ["IDR", 2],
    ["JPY", 0],
    ["KRW", 0],
    ["CLP", 0],
    ["KWD", 3],
    ["BHD", 3],
  ])("%s has %i minor units in ISO 4217", (code, digits) => {
    expect(getIsoMinorUnits(code)).toBe(digits);
  });

  it("supports only 0 and 2 minor units", () => {
    expect(isSupportedCurrency("UAH")).toBe(true);
    expect(isSupportedCurrency("JPY")).toBe(true);
    expect(isSupportedCurrency("KWD")).toBe(false);
    expect(isSupportedCurrency("XYZ")).toBe(false);
    expect(isSupportedCurrency("uah")).toBe(false);
    expect(() => getMinorUnits("BHD")).toThrow(UnsupportedCurrencyError);
  });

  it("lists supported codes sorted, without 3-decimal currencies", () => {
    expect(SUPPORTED_CURRENCIES).toContain("UAH");
    expect(SUPPORTED_CURRENCIES).not.toContain("KWD");
    expect(SUPPORTED_CURRENCIES).toEqual(SUPPORTED_CURRENCIES.toSorted());
    expect(SUPPORTED_CURRENCIES.every((code) => getMinorUnits(code) <= 2)).toBe(true);
  });
});
