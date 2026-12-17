import { describe, expect, it } from "vitest";

import type { Wallet } from "@/api/schemas.ts";

import { balanceIn, currencySymbol, totalIn, totalsByCurrency, walletColor } from "./view.ts";

const wallet = (over: Partial<Wallet>): Wallet => ({
  id: "w",
  name: "W",
  type: "bank_card",
  currency: "UAH",
  initial_balance: "0",
  balance: "100.10",
  source: "manual",
  kind: "regular",
  archived: false,
  ...over,
});

const ok = (amount: string, currency = "UAH"): Wallet["converted_balance"] => ({
  status: "ok",
  amount,
  currency,
  rate: "1",
  providers: [] as string[],
  as_of: null,
  stale: false,
});

describe("wallet view helpers", () => {
  it("gives a wallet the same colour every time", () => {
    expect(walletColor("abc")).toBe(walletColor("abc"));
  });

  it("shows the symbol of the three main currencies and the code of the others", () => {
    expect(currencySymbol("UAH")).toBe("₴");
    expect(currencySymbol("USD")).toBe("$");
    expect(currencySymbol("EUR")).toBe("€");
    expect(currencySymbol("PLN")).toBe("PLN");
  });

  it("sums the balances per currency without float errors", () => {
    const list = [
      wallet({ balance: "0.10" }),
      wallet({ balance: "0.20" }),
      wallet({ currency: "USD", balance: "5.00" }),
    ];

    expect(totalsByCurrency(list)).toEqual([
      ["UAH", "0.3"],
      ["USD", "5"],
    ]);
  });

  it("converts to the display currency and refuses a total when a rate is missing", () => {
    const usd = wallet({ currency: "USD", balance: "10", converted_balance: ok("400") });

    const pln = wallet({
      currency: "PLN",
      converted_balance: {
        status: "rate_unavailable",
        currency: "UAH",
        reason: "not_published",
        missing_currencies: ["PLN"],
      },
    });

    expect(balanceIn(wallet({ balance: "50" }), "UAH")).toBe("50");
    expect(balanceIn(usd, "UAH")).toBe("400");
    expect(totalIn([wallet({ balance: "50" }), usd], "UAH")).toBe("450");
    expect(totalIn([usd, pln], "UAH")).toBeNull();
  });
});
