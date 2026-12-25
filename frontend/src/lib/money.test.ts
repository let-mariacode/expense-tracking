import { describe, expect, it } from "vitest";

import {
  compareAmounts,
  divideAmount,
  formatMoney,
  formatThousands,
  isDecimalString,
  percentChange,
  percentOf,
  subtractAmounts,
  sumAmounts,
} from "./money.ts";

const plain = (text: string) => text.replaceAll(/\s/gu, " ");

const uk = (amount: string, currency: string, extra = {}) =>
  plain(formatMoney(amount, currency, { locale: "uk", ...extra }));

const en = (amount: string, currency: string, extra = {}) =>
  formatMoney(amount, currency, { locale: "en", ...extra });

describe("formatMoney", () => {
  it("formats with the currency's usual digits", () => {
    expect(formatMoney("1234.5", "USD", { locale: "en-US" })).toBe("$1,234.50");
    expect(formatMoney("1200", "JPY", { locale: "en-US" })).toBe("¥1,200");
    expect(plain(formatMoney("-1234.5", "UAH", { locale: "uk-UA" }))).toBe("−1 234,50 ₴");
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
    expect(formatMoney("-5", "USD", { locale: "en-US" })).toBe("−$5.00");
  });

  it("follows the design in Ukrainian: hryvnia after the number, dollar and euro before it", () => {
    expect(uk("-842.5", "UAH")).toBe("−842,50 ₴");
    expect(uk("62000", "UAH", { signDisplay: "exceptZero" })).toBe("+62 000,00 ₴");
    expect(uk("144680.4", "UAH")).toBe("144 680,40 ₴");
    expect(uk("-15.49", "USD")).toBe("−$15,49");
    expect(uk("1240", "USD")).toBe("$1 240,00");
    expect(uk("860", "EUR")).toBe("€860,00");
    expect(uk("1200", "PLN")).toBe("1 200,00 PLN");
  });

  it("follows the design in English: symbol first, dot decimals", () => {
    expect(en("-842.5", "UAH")).toBe("−₴842.50");
    expect(en("62000", "UAH", { signDisplay: "exceptZero" })).toBe("+₴62,000.00");
    expect(en("-15.49", "USD")).toBe("−$15.49");
  });

  it("drops the decimals of a whole total only when asked, keeping fractions", () => {
    expect(
      plain(
        formatMoney("64320", "UAH", { locale: "uk", signDisplay: "exceptZero", trimWhole: true }),
      ),
    ).toBe("+64 320 ₴");

    expect(plain(formatMoney("-38420.5", "UAH", { locale: "uk", trimWhole: true }))).toBe(
      "−38 420,50 ₴",
    );

    expect(plain(formatMoney("64320", "UAH", { locale: "uk" }))).toBe("64 320,00 ₴");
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

describe("analytics helpers", () => {
  it("computes whole-percent changes and shares exactly", () => {
    expect(percentChange("35345.00", "38420.00")).toBe("-8");
    expect(percentChange("67000", "64320")).toBe("4");
    expect(percentChange("10", "0")).toBeNull();
    expect(percentOf("25900", "64320")).toBe("40");
    expect(percentOf("1", "0")).toBeNull();
  });

  it("subtracts and divides decimal strings", () => {
    expect(subtractAmounts("0.3", "0.1")).toBe("0.2");
    expect(divideAmount("38420", 8)).toBe("4802.5");
  });

  it("shortens amounts to thousands", () => {
    expect(formatThousands("64320", "UAH", "uk")).toBe("64,3 тис. ₴");
    expect(formatThousands("38420", "UAH", "en")).toBe("₴38.4k");
    expect(formatThousands("-32700", "UAH", "uk")).toBe("−32,7 тис. ₴");
    expect(formatThousands("640", "USD", "en")).toBe("$640");
    expect(formatThousands("1500", "PLN", "en")).toBe("1.5k PLN");
    expect(formatThousands("0.28", "USD", "en")).toBe("$0.28");
    expect(formatThousands("-0.5", "USD", "uk")).toBe("−$0,50");
    expect(formatThousands("0.001", "USD", "en")).toBe("$0");
  });

  it("puts $ and € first in Ukrainian, but ₴ last", () => {
    expect(formatThousands("640", "USD", "uk")).toBe("$640");
    expect(formatThousands("-32700", "EUR", "uk")).toBe("−€32,7 тис.");
    expect(formatThousands("64320", "UAH", "uk")).toBe("64,3 тис. ₴");
  });
});
