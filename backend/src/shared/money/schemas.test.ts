import { describe, expect, it } from "vitest";

import { currencyCodeSchema } from "../validation/currency.js";

import { decimalStringSchema, moneyAmountSchema, moneySchema } from "./schemas.js";

describe("decimalStringSchema", () => {
  it("accepts decimal strings of any scale", () => {
    expect(decimalStringSchema.parse("41.123456789")).toBe("41.123456789");
  });

  it.each([12.5, "1e3", "", " 1", "abc"])("rejects %j", (input) => {
    expect(decimalStringSchema.safeParse(input).success).toBe(false);
  });
});

describe("moneyAmountSchema", () => {
  it.each(["0", "-0.01", "12.5", "999999999999.99", "-999999999999.99"])("accepts %s", (v) => {
    expect(moneyAmountSchema.parse(v)).toBe(v);
  });

  it.each(["0.001", "1000000000000", "-1000000000000.00", "12.345"])("rejects %s", (v) => {
    expect(moneyAmountSchema.safeParse(v).success).toBe(false);
  });

  it("rejects JavaScript numbers", () => {
    expect(moneyAmountSchema.safeParse(12.5).success).toBe(false);
  });
});

describe("moneySchema", () => {
  it("accepts amounts that fit the currency", () => {
    expect(moneySchema.parse({ amount: "12.50", currency: "UAH" })).toEqual({
      amount: "12.50",
      currency: "UAH",
    });

    expect(moneySchema.parse({ amount: "1200", currency: "JPY" }).amount).toBe("1200");
  });

  it("rejects decimals a zero-decimal currency cannot hold", () => {
    const result = moneySchema.safeParse({ amount: "12.5", currency: "JPY" });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["amount"]);
  });

  it("rejects 3-decimal currencies", () => {
    expect(moneySchema.safeParse({ amount: "1.00", currency: "KWD" }).success).toBe(false);
  });
});

describe("currencyCodeSchema", () => {
  it("accepts supported ISO 4217 codes", () => {
    for (const code of ["UAH", "USD", "EUR", "PLN", "GBP", "JPY"]) {
      expect(currencyCodeSchema.parse(code)).toBe(code);
    }
  });

  it.each([
    ["eur", "uppercase"],
    ["XYZ", "Unknown"],
    ["KWD", "more than 2 decimal places"],
    ["BHD", "more than 2 decimal places"],
    ["XAU", "Unknown"],
  ])("rejects %s with a single clear message", (code, message) => {
    const result = currencyCodeSchema.safeParse(code);

    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.message).toContain(message);
  });
});

describe("schema robustness", () => {
  it("reports malformed input as issues instead of throwing", () => {
    expect(moneyAmountSchema.safeParse("abc").success).toBe(false);
    expect(moneySchema.safeParse({ amount: "abc", currency: "KWD" }).success).toBe(false);
    expect(moneySchema.safeParse({ amount: "1.5", currency: "nope" }).success).toBe(false);
  });
});
