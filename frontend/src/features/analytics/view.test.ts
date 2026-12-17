import { describe, expect, it } from "vitest";

import type { CategoryTotal, Transaction } from "@/api/schemas.ts";

import {
  balanceSeries,
  categoryChanges,
  categoryShares,
  fillMonths,
  monthKeys,
  monthRange,
  movement,
  previousMonth,
  rangeChange,
  savingsRate,
  shortMonth,
  topExpenses,
} from "./view.ts";

const total = (id: string | null, amount: string): CategoryTotal => ({
  category_id: id,
  total: amount,
  percentage: "0",
  count: 1,
});

describe("analytics view helpers", () => {
  it("lists the months ending with the current one", () => {
    expect(monthKeys("2026-12-09", 3)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthKeys("2026-02-01", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
    expect(previousMonth("2026-01")).toBe("2025-12");
  });

  it("fills months the API has no row for with zeros", () => {
    const points = fillMonths(
      ["2026-11", "2026-12"],
      [{ period: "2026-12", expenses: "5", income: "9", net: "4" }],
    );

    expect(points[0]).toEqual({ key: "2026-11", income: "0", expenses: "0", net: "0" });
    expect(points[1]?.net).toBe("4");
  });

  it("stops the current month at today and takes a past month whole", () => {
    expect(monthRange("2026-12", "2026-12-09")).toEqual({ from: "2026-12-01", to: "2026-12-09" });
    expect(monthRange("2026-11", "2026-12-09")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });

  it("names short months with a capital", () => {
    expect(shortMonth("2026-12", "en")).toBe("Dec");
    expect(shortMonth("2026-12", "uk")).toBe("Гру");
  });

  it("walks the balance back with the net of the later months", () => {
    const points = [
      { key: "a", income: "0", expenses: "0", net: "10" },
      { key: "b", income: "0", expenses: "0", net: "-5" },
      { key: "c", income: "0", expenses: "0", net: "20" },
    ];

    expect(balanceSeries("100", points)).toEqual(["85", "80", "100"]);
    expect(rangeChange(points)).toBe("25");
  });

  it("reports the direction of a change, or nothing when there was no base", () => {
    expect(movement("35345", "38420")).toEqual({ direction: "less", percent: "8" });
    expect(movement("10", "10")).toEqual({ direction: "same", percent: "0" });
    expect(movement("250.5", "94200")).toEqual({ direction: "less", percent: "99" });
    expect(movement("0", "94200")).toEqual({ direction: "less", percent: "100" });
    expect(movement("10", "0")).toBeNull();
    expect(movement("10", undefined)).toBeNull();
  });

  it("computes the savings rate, and none without income", () => {
    expect(savingsRate("64320", "38420")).toBe("40");
    expect(savingsRate("0", "10")).toBeNull();
  });

  it("keeps the four largest categories and sums the rest as Other", () => {
    const shares = categoryShares(
      [
        total("a", "50"),
        total("b", "20"),
        total("c", "10"),
        total("d", "10"),
        total("e", "5"),
        total("f", "5"),
      ],
      "100",
      (id) => id ?? "-",
      "Other",
    );

    expect(shares.map((share) => share.name)).toEqual(["a", "b", "c", "d", "Other"]);
    expect(shares.at(-1)).toMatchObject({ total: "10", percent: "10" });
  });

  it("compares the top three categories with the month before", () => {
    const changes = categoryChanges(
      [total("a", "106"), total("b", "88"), total("c", "10"), total("d", "1")],
      [total("a", "100"), total("b", "100"), total("c", "10")],
    );

    expect(changes).toEqual([
      { id: "a", direction: "more", percent: "6" },
      { id: "b", direction: "less", percent: "12" },
      { id: "c", direction: "same", percent: "0" },
    ]);
  });
});

const row = (id: string, amount: string, extra: Partial<Transaction> = {}): Transaction =>
  ({
    id,
    settlement_amount: amount,
    settlement_currency: "UAH",
    converted: null,
    transfer_transaction_id: null,
    refund_of_transaction_id: null,
    ...extra,
  }) as Transaction;

describe("topExpenses", () => {
  it("takes a linked refund off the purchase", () => {
    const tops = topExpenses([row("a", "-300.00"), row("b", "-250.00")], "UAH", 5, [
      row("r", "100.00", { refund_of_transaction_id: "a" }),
    ]);

    expect(tops.map((entry) => [entry.transaction.id, entry.amount])).toEqual([
      ["b", "250.00"],
      ["a", "200"],
    ]);
  });

  it("drops a fully refunded purchase and ignores unlinked refunds", () => {
    const tops = topExpenses([row("a", "-300.00"), row("b", "-50.00")], "UAH", 5, [
      row("r1", "200.00", { refund_of_transaction_id: "a" }),
      row("r2", "100.00", { refund_of_transaction_id: "a" }),
      row("r3", "40.00"),
    ]);

    expect(tops.map((entry) => entry.transaction.id)).toEqual(["b"]);
  });
});
