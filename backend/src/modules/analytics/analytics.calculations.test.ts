import { describe, expect, it } from "vitest";

import {
  periodsBetween,
  shareRefund,
  summarize,
  trend,
  type ConvertedItem,
} from "./analytics.calculations.js";

const item = (amount: string, categoryId: string | null = null, localDay = "2026-12-01") =>
  ({ amount, categoryId, localDay }) satisfies ConvertedItem;

describe("summarize", () => {
  it("returns zeros for no transactions", () => {
    expect(summarize([], "UAH")).toEqual({
      totalExpenses: "0.00",
      totalIncome: "0.00",
      net: "0.00",
      expenseCount: 0,
      incomeCount: 0,
      expenseCategories: [],
      incomeCategories: [],
    });
  });

  it("tells expenses from income by sign, and ignores zero", () => {
    const result = summarize([item("-10.50"), item("3.25"), item("0.00"), item("-0.00")], "UAH");

    expect(result).toMatchObject({
      totalExpenses: "10.50",
      totalIncome: "3.25",
      net: "-7.25",
      expenseCount: 1,
      incomeCount: 1,
    });
  });

  it("counts a refund (a positive amount in an expense category) as income", () => {
    const result = summarize([item("-100", "food"), item("30", "food")], "UAH");

    expect(result.totalExpenses).toBe("100.00");
    expect(result.totalIncome).toBe("30.00");

    expect(result.expenseCategories).toEqual([
      { categoryId: "food", total: "100.00", percentage: "100.00", count: 1 },
    ]);

    expect(result.incomeCategories).toEqual([
      { categoryId: "food", total: "30.00", percentage: "100.00", count: 1 },
    ]);
  });

  it("lets a refund linked to its purchase reduce the expenses of the purchase's category", () => {
    const refund = { ...item("30", "food"), refund: true };

    const result = summarize([item("-100", "food"), item("-50", "taxi"), refund], "UAH");

    expect(result.totalExpenses).toBe("120.00");
    expect(result.totalIncome).toBe("0.00");
    expect(result.net).toBe("-120.00");
    expect(result.expenseCount).toBe(2);
    expect(result.incomeCount).toBe(0);

    expect(result.expenseCategories).toEqual([
      { categoryId: "food", total: "70.00", percentage: "58.33", count: 1 },
      { categoryId: "taxi", total: "50.00", percentage: "41.67", count: 1 },
    ]);

    expect(result.incomeCategories).toEqual([]);
  });

  it("gives shares to the categories that spent, not to one a late refund left below zero", () => {
    const refund = { ...item("300", "food"), refund: true };

    const result = summarize([refund, item("-100", "taxi")], "UAH");

    expect(result.totalExpenses).toBe("-200.00");

    expect(result.expenseCategories).toMatchObject([
      { categoryId: "taxi", total: "100.00", percentage: "100.00" },
      { categoryId: "food", total: "-300.00", percentage: "0.00" },
    ]);
  });

  it("keeps the net the same whether a refund is linked or not", () => {
    const unlinked = summarize([item("-100"), item("30")], "UAH");
    const linked = summarize([item("-100"), { ...item("30"), refund: true }], "UAH");

    expect(linked.net).toBe(unlinked.net);
  });

  it("adds without floating-point error", () => {
    const result = summarize(
      Array.from({ length: 10 }, () => item("-0.10")),
      "UAH",
    );

    expect(result.totalExpenses).toBe("1.00");
  });

  it("handles very large totals exactly", () => {
    const result = summarize([item("-999999999999.99"), item("-999999999999.99")], "UAH");

    expect(result.totalExpenses).toBe("1999999999999.98");
  });

  it("sorts categories largest first, uncategorized included, and breaks ties by id", () => {
    const result = summarize(
      [item("-5", "b"), item("-5", "a"), item("-20", null), item("-1", "c")],
      "UAH",
    );

    expect(result.expenseCategories.map((entry) => entry.categoryId)).toEqual([
      null,
      "a",
      "b",
      "c",
    ]);
  });

  it("rounds percentages half to even, to 2 places", () => {
    expect(
      summarize([item("-1", "x"), item("-7", "y")], "UAH").expenseCategories.map(
        (e) => e.percentage,
      ),
    ).toEqual(["87.50", "12.50"]);

    expect(
      summarize([item("-1", "x"), item("-15", "y")], "UAH").expenseCategories.map(
        (e) => e.percentage,
      ),
    ).toEqual(["93.75", "6.25"]);

    expect(
      summarize([item("-1", "x"), item("-2", "y")], "UAH").expenseCategories.map(
        (e) => e.percentage,
      ),
    ).toEqual(["66.67", "33.33"]);

    expect(
      summarize([item("-19999", "y"), item("-1", "x")], "UAH").expenseCategories.map(
        (entry) => entry.percentage,
      ),
    ).toEqual(["100.00", "0.00"]);
  });

  it("uses the minor units of the display currency", () => {
    expect(summarize([item("-1000"), item("250")], "JPY")).toMatchObject({
      totalExpenses: "1000",
      totalIncome: "250",
      net: "-750",
    });
  });
});

describe("periodsBetween", () => {
  it("lists every day, inclusive", () => {
    expect(periodsBetween("2026-02-27", "2026-03-02", "day")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
  });

  it("includes 29 February in a leap year", () => {
    expect(periodsBetween("2028-02-28", "2028-03-01", "day")).toEqual([
      "2028-02-28",
      "2028-02-29",
      "2028-03-01",
    ]);
  });

  it("lists every month across a year boundary", () => {
    expect(periodsBetween("2026-11-30", "2027-01-01", "month")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
  });

  it("gives one period for one day", () => {
    expect(periodsBetween("2026-12-01", "2026-12-01", "day")).toEqual(["2026-12-01"]);
    expect(periodsBetween("2026-12-01", "2026-12-31", "month")).toEqual(["2026-12"]);
  });
});

describe("trend", () => {
  it("sums per period and fills gaps with zeros", () => {
    const series = trend(
      [
        item("-10", null, "2026-12-01"),
        item("-5", null, "2026-12-01"),
        item("7", null, "2026-12-03"),
      ],
      { from: "2026-12-01", to: "2026-12-03", interval: "day" },
      "UAH",
    );

    expect(series).toEqual([
      { period: "2026-12-01", expenses: "15.00", income: "0.00", net: "-15.00" },
      { period: "2026-12-02", expenses: "0.00", income: "0.00", net: "0.00" },
      { period: "2026-12-03", expenses: "0.00", income: "7.00", net: "7.00" },
    ]);
  });

  it("groups days into months", () => {
    const series = trend(
      [
        item("-10", null, "2026-11-30"),
        item("-5", null, "2026-12-01"),
        item("-1", null, "2026-12-31"),
      ],
      { from: "2026-11-01", to: "2026-12-31", interval: "month" },
      "UAH",
    );

    expect(series.map((point) => [point.period, point.expenses])).toEqual([
      ["2026-11", "10.00"],
      ["2026-12", "6.00"],
    ]);
  });

  it("refuses a transaction outside the range instead of hiding it", () => {
    expect(() =>
      trend(
        [item("-1", null, "2027-01-01")],
        { from: "2026-12-01", to: "2026-12-31", interval: "day" },
        "UAH",
      ),
    ).toThrow("outside the requested range");
  });
});

describe("trend with refunds", () => {
  it("takes a linked refund off the expenses of the period it arrives in", () => {
    const series = trend(
      [
        item("-100", "food", "2026-11-20"),
        item("-40", "food", "2026-12-02"),
        { ...item("30", "food", "2026-12-10"), refund: true },
      ],
      { from: "2026-11-01", to: "2026-12-31", interval: "month" },
      "UAH",
    );

    expect(series).toEqual([
      { period: "2026-11", expenses: "100.00", income: "0.00", net: "-100.00" },
      { period: "2026-12", expenses: "10.00", income: "0.00", net: "-10.00" },
    ]);
  });
});

describe("shareRefund", () => {
  const parts = (...amounts: string[]) => amounts.map((amount) => ({ amount }));

  it.each([
    ["10.00", ["-33.33", "-33.33", "-33.34"], "UAH", ["3.33", "3.33", "3.34"]],
    ["0.02", ["-1.00", "-1.00", "-1.00"], "UAH", ["0.00", "0.00", "0.02"]],
    ["100.00", ["-70.00", "-30.00"], "UAH", ["70.00", "30.00"]],
    ["100", ["-1", "-2"], "JPY", ["33", "67"]],
  ])("divides %s over %j", (amount, weights, currency, expected) => {
    expect(shareRefund(amount, parts(...weights), currency).map((p) => p.amount)).toEqual(expected);
  });
});
