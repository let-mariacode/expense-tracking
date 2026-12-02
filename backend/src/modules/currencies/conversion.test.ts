import { describe, expect, it } from "vitest";
import { convertAmount, MissingRateError } from "./conversion.js";

describe("convertAmount", () => {
  it("converts a foreign currency to UAH", () => {
    expect(convertAmount({ amount: "100.00", from: "USD", to: "UAH", fromRate: "41.25" })).toEqual({
      amount: "4125.00",
      rate: "41.25",
    });
  });

  it("converts UAH to a foreign currency (the inverse direction)", () => {
    expect(convertAmount({ amount: "4125.00", from: "UAH", to: "USD", toRate: "41.25" })).toEqual({
      amount: "100.00",
      rate: "0.024242424242",
    });
  });

  it("converts across two currencies through UAH", () => {
    const result = convertAmount({
      amount: "10.00",
      from: "EUR",
      to: "USD",
      fromRate: "45",
      toRate: "41.25",
    });

    // 10 * 45 / 41.25 = 10.909090...
    expect(result.amount).toBe("10.91");
    expect(result.rate).toBe("1.090909090909");
  });

  it("keeps the sign of negative amounts", () => {
    expect(
      convertAmount({ amount: "-100.00", from: "USD", to: "UAH", fromRate: "41.25" }).amount,
    ).toBe("-4125.00");
  });

  it("rounds once at the end, half to even", () => {
    // 0.125 UAH-equivalent: 1 * 0.125 = 0.125 -> 0.12 (tie goes to the even digit)
    expect(convertAmount({ amount: "1", from: "XXX", to: "UAH", fromRate: "0.125" }).amount).toBe(
      "0.12",
    );

    expect(convertAmount({ amount: "1", from: "XXX", to: "UAH", fromRate: "0.135" }).amount).toBe(
      "0.14",
    );
  });

  it("does not round between the two legs", () => {
    // Rounding the first leg to cents would give 3.33 * 3 = 9.99.
    expect(
      convertAmount({ amount: "1.00", from: "EUR", to: "USD", fromRate: "10", toRate: "3" }).amount,
    ).toBe("3.33");

    expect(
      convertAmount({ amount: "3.00", from: "EUR", to: "USD", fromRate: "10", toRate: "3" }).amount,
    ).toBe("10.00");
  });

  it("uses the minor units of the target currency", () => {
    expect(
      convertAmount({ amount: "100.00", from: "UAH", to: "JPY", toRate: "0.2654" }).amount,
    ).toBe("377");

    expect(
      convertAmount({ amount: "1000", from: "JPY", to: "UAH", fromRate: "0.2654" }).amount,
    ).toBe("265.40");
  });

  it("handles zero and very large amounts exactly", () => {
    expect(
      convertAmount({ amount: "0.00", from: "USD", to: "UAH", fromRate: "41.25" }).amount,
    ).toBe("0.00");

    expect(
      convertAmount({ amount: "999999999999.99", from: "USD", to: "UAH", fromRate: "41.2512" })
        .amount,
    ).toBe("41251199999999.59");
  });

  it("returns the same amount for the same currency without any rate", () => {
    expect(convertAmount({ amount: "12.5", from: "USD", to: "USD" })).toEqual({
      amount: "12.50",
      rate: "1",
    });
  });

  it("throws for a missing or non-positive rate instead of guessing", () => {
    expect(() => convertAmount({ amount: "1", from: "USD", to: "UAH" })).toThrow(MissingRateError);
    expect(() => convertAmount({ amount: "1", from: "USD", to: "UAH", fromRate: "0" })).toThrow(
      MissingRateError,
    );
  });
});
