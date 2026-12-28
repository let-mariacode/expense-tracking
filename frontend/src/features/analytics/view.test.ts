import { describe, expect, it } from "vitest";

import type { CategoryTotal } from "@/api/schemas.ts";

import {
  balanceRange,
  balanceSeries,
  categoryChanges,
  categoryShares,
  unmatchedRefunds,
  fillMonths,
  monthKeys,
  monthRange,
  movement,
  previousMonth,
  rangeChange,
  savingsRate,
  shortMonth,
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
      (id) => id ?? "-",
      "Other",
    );

    expect(shares.map((share) => share.name)).toEqual(["a", "b", "c", "d", "Other"]);
    expect(shares.at(-1)).toMatchObject({ total: "10", percent: "10" });
  });

  it("leaves a category that refunds took below zero out of the shares", () => {
    const totals = [total("food", "-300"), total("taxi", "100")];

    expect(categoryShares(totals, (id) => id ?? "-", "Other")).toMatchObject([
      { name: "taxi", percent: "100" },
    ]);

    expect(unmatchedRefunds(totals)).toBe("-300");
    expect(unmatchedRefunds([total("taxi", "100")])).toBeNull();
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

describe("balanceRange", () => {
  it("spans at least a fifth of the balance, so a small change stays small", () => {
    expect(balanceRange([10_000, 10_010])).toEqual([9004, 11006]);
  });

  it("does not go below zero for a balance that never did", () => {
    expect(balanceRange([0, 0])).toEqual([0, 100]);
  });

  it("keeps a margin around a wide change", () => {
    expect(balanceRange([-1_000, 1_000])).toEqual([-1300, 1300]);
  });
});
