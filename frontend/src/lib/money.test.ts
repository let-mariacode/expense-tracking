import { describe, expect, it } from "vitest";
import { compareAmounts, formatMoney, isDecimalString, sumAmounts } from "./money.ts";

// Intl output uses narrow/non-breaking spaces in some locales; compare loosely.
const plain = (text: string) => text.replaceAll(/\s/gu, " ");

describe("formatMoney", () => {
  it("formats with the currency's usual digits", () => {
    expect(formatMoney("1234.5", "USD", { locale: "en-US" })).toBe("$1,234.50");
    expect(formatMoney("1200", "JPY", { locale: "en-US" })).toBe("¥1,200");
    expect(plain(formatMoney("-1234.5", "UAH", { locale: "uk-UA" }))).toBe("-1 234,50 ₴");
  });

  it("is exact beyond float64 precision", () => {
    expect(formatMoney("12345678901234567.89", "USD", { locale: "en-US" })).toBe(
      "$12,345,678,901,234,567.89",
    );
    expect(formatMoney("0.1", "USD", { locale: "en-US" })).toBe("$0.10");
  });

  it("never hides decimals present in the data", () => {
    expect(formatMoney("1200.5", "JPY", { locale: "en-US" })).toBe("¥1,200.5");
    expect(formatMoney("1.005", "USD", { locale: "en-US" })).toBe("$1.005");
  });

  it("shows zero without a sign, and signs on request", () => {
    expect(formatMoney("-0.00", "USD", { locale: "en-US" })).toBe("$0.00");
    expect(formatMoney("5", "USD", { locale: "en-US", signDisplay: "always" })).toBe("+$5.00");
    expect(formatMoney("-5", "USD", { locale: "en-US" })).toBe("-$5.00");
  });

  it.each([["1e3"], ["12.5 "], [""], ["NaN"], ["1,000"]])("rejects %j", (input) => {
    expect(() => formatMoney(input, "USD")).toThrow(/Invalid decimal/);
  });
});

describe("decimal helpers", () => {
  it("sums without floating-point error", () => {
    expect(sumAmounts(["0.1", "0.2"])).toBe("0.3");
    expect(sumAmounts(["999999999999.99", "0.01"])).toBe("1000000000000");
    expect(sumAmounts(["-5.25", "5.25"])).toBe("0");
    expect(sumAmounts([])).toBe("0");
  });

  it("compares exactly", () => {
    expect(compareAmounts("0.30", "0.3")).toBe(0);
    expect(compareAmounts("12345678901234567.01", "12345678901234567.02")).toBe(-1);
    expect(compareAmounts("-1", "-2")).toBe(1);
  });

  it("validates decimal strings", () => {
    expect(isDecimalString("-12.50")).toBe(true);
    expect(isDecimalString(12.5)).toBe(false);
    expect(isDecimalString("+1")).toBe(false);
  });
});
