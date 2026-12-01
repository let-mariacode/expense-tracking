import { describe, expect, it } from "vitest";
import type { AppError } from "../../shared/errors/app-error.js";
import { resolveAmounts } from "./amounts.js";

/** The body field a rejected input is blamed on, or undefined when accepted. */
function failingField(input: Parameters<typeof resolveAmounts>[0]): string | undefined {
  try {
    resolveAmounts(input);
  } catch (err) {
    return (err as AppError).details?.[0]?.path.replace("body.", "");
  }

  return undefined;
}

describe("resolveAmounts", () => {
  const uah = { currency: "UAH", walletCurrency: "UAH" };

  it("settles a wallet-currency amount as itself, padded to the minor units", () => {
    expect(resolveAmounts({ ...uah, amount: "-12.5" })).toEqual({
      amount: "-12.50",
      settlementAmount: "-12.50",
    });
  });

  it("keeps large amounts exact", () => {
    expect(resolveAmounts({ ...uah, amount: "999999999999.99" }).amount).toBe("999999999999.99");
  });

  it("rejects zero and more decimals than the currency has", () => {
    expect(failingField({ ...uah, amount: "0.00" })).toBe("amount");
    expect(failingField({ ...uah, amount: "1.005" })).toBe("amount");
    expect(failingField({ amount: "10.5", currency: "JPY", walletCurrency: "JPY" })).toBe("amount");
  });

  it("rejects a different settlement amount in the same currency", () => {
    expect(failingField({ ...uah, amount: "-10", settlementAmount: "-11" })).toBe(
      "settlement_amount",
    );
  });

  it("takes both amounts for another currency, each with its own minor units", () => {
    expect(
      resolveAmounts({
        amount: "-1500",
        currency: "JPY",
        walletCurrency: "UAH",
        settlementAmount: "-411.2",
      }),
    ).toEqual({ amount: "-1500", settlementAmount: "-411.20" });
  });

  it("requires a settlement amount with the same sign for another currency", () => {
    const usd = { amount: "-10", currency: "USD", walletCurrency: "UAH" };

    expect(failingField(usd)).toBe("settlement_amount");
    expect(failingField({ ...usd, settlementAmount: "410" })).toBe("settlement_amount");
    expect(failingField({ ...usd, settlementAmount: "0" })).toBe("settlement_amount");
  });
});
