import { describe, expect, it } from "vitest";

import type { Transaction } from "@/api/schemas.ts";

import { dayTotalLabel, groupByDay, initials, summarize, totalsByCurrency } from "./view.ts";

const row = (id: string, amount: string, over: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    wallet_id: "w",
    occurred_at: "2026-12-08T10:00:00.000Z",
    source: "manual",
    amount,
    currency: "UAH",
    settlement_amount: amount,
    settlement_currency: "UAH",
    description: id,
    merchant_name: null,
    category_id: null,
    category_source: null,
    merchant_key: null,
    transfer_transaction_id: null,
    ...over,
  }) as Transaction;

describe("transaction list helpers", () => {
  it("groups rows by local day, keeping the order of the list", () => {
    const groups = groupByDay([
      row("a", "-1.00"),
      row("b", "-2.00", { occurred_at: "2026-12-08T09:00:00.000Z" }),
      row("c", "-3.00", { occurred_at: "2026-12-07T09:00:00.000Z" }),
    ]);

    expect(groups.map((group) => group.rows.map((item) => item.id))).toEqual([["a", "b"], ["c"]]);
  });

  it("totals a day per currency without mixing them, skipping transfers", () => {
    const rows = [
      row("a", "-4280.00"),
      row("b", "-15.49", {
        currency: "USD",
        settlement_amount: "-15.49",
        settlement_currency: "USD",
      }),
      row("c", "-500.00", { transfer_transaction_id: "x" }),
    ];

    expect(Object.fromEntries(totalsByCurrency(rows))).toEqual({ UAH: "-4280", USD: "-15.49" });
    expect(dayTotalLabel(rows, "en", "and")).toMatch(/^.*4,280.* and .*15\.49/);
  });

  it("summarizes in the display currency, and refuses a guess when a rate is missing", () => {
    const converted = row("a", "-10.00", {
      settlement_currency: "EUR",
      converted: { status: "ok", amount: "-450.00", currency: "UAH", rate: "45", rate_date: null },
    } as Partial<Transaction>);

    expect(summarize([row("i", "1000.00"), row("e", "-250.50"), converted], "UAH")).toEqual({
      income: "1000",
      expenses: "-700.5",
      net: "299.5",
    });

    expect(summarize([row("e", "-1.00", { settlement_currency: "EUR" })], "UAH")).toBeNull();
  });

  it("takes the first two letters, uppercase, for the avatar", () => {
    expect(initials("Сільпо")).toBe("СІ");
  });
});
