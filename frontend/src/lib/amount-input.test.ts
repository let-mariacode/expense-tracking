import { describe, expect, it } from "vitest";

import { parseAmountInput } from "./amount-input.ts";

describe("parseAmountInput", () => {
  const money = { minorUnits: 2 };

  it.each([
    ["12.50", "12.50"],
    ["12,5", "12.5"],
    [" 1 234,00 ", "1234.00"],
    ["007", "7"],
    ["0.01", "0.01"],
    ["12.", "12"],
    ["999999999999.99", "999999999999.99"],
  ])("reads %s as %s", (input, expected) => {
    expect(parseAmountInput(input, money)).toBe(expected);
  });

  it.each(["", "abc", "1.234", "1,234.50", "1e5", "-5", "0", "0,00", "1000000000000"])(
    "rejects %s",
    (input) => {
      expect(parseAmountInput(input, money)).toBeNull();
    },
  );

  it("follows the currency's minor units", () => {
    expect(parseAmountInput("1200", { minorUnits: 0 })).toBe("1200");
    expect(parseAmountInput("12.5", { minorUnits: 0 })).toBeNull();
  });

  it("allows a negative or zero balance when asked", () => {
    const balance = { minorUnits: 2, allowNegative: true, allowZero: true };

    expect(parseAmountInput("-200,10", balance)).toBe("-200.10");
    expect(parseAmountInput("-0", balance)).toBe("0");
  });
});
