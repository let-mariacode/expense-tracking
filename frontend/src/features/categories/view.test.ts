import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";

import type { AnalyticsSummary, Category, MerchantRule } from "@/api/schemas.ts";

import { categoryAvatar, categoryInitials, categoryRows } from "./view.ts";

const t = ((key: string) => key.split(".").at(-1)) as unknown as TFunction;

const category = (id: string, over: Partial<Category> = {}): Category => ({
  id,
  kind: "expense",
  is_system: false,
  slug: null,
  name: id,
  ...over,
});

const summary = {
  expense_categories: [
    { category_id: "small", total: "10.00", percentage: "10", count: 1 },
    { category_id: "big", total: "90.00", percentage: "90", count: 4 },
  ],
  income_categories: [{ category_id: "pay", total: "500.00", percentage: "100", count: 1 }],
} as unknown as AnalyticsSummary;

describe("categoryInitials", () => {
  it("capitalises the first letter and lowers the second", () => {
    expect(categoryInitials("Продукти")).toBe("Пр");
    expect(categoryInitials("  собака")).toBe("Со");
    expect(categoryInitials("Я")).toBe("Я");
  });
});

describe("categoryAvatar", () => {
  it("uses the mockup colour of a built-in category and a stable one otherwise", () => {
    const groceries = category("g", { slug: "groceries", is_system: true, name: null });

    expect(categoryAvatar(groceries, "Продукти")).toContain("avatar-1");
    expect(categoryAvatar(category("x"), "x")).toBe(categoryAvatar(category("x"), "x"));
  });
});

describe("categoryRows", () => {
  const rules: MerchantRule[] = [
    { id: "r1", merchant_key: "silpo", kind: "expense", category_id: "big" },
    { id: "r2", merchant_key: "atb", kind: "expense", category_id: "big" },
  ];

  it("puts expenses first, largest total first, with counts and rules", () => {
    const rows = categoryRows(
      [category("none"), category("pay", { kind: "income" }), category("small"), category("big")],
      summary,
      rules,
      t,
    );

    expect(rows.map((row) => row.category.id)).toEqual(["big", "small", "none", "pay"]);
    expect(rows[0]).toMatchObject({ total: "90.00", count: 4, rules: 2, percentage: "90" });
    expect(rows[2]).toMatchObject({ total: null, count: 0, rules: 0 });
  });

  it("works before the summary has loaded", () => {
    expect(categoryRows([category("a")], undefined, [], t)[0]).toMatchObject({
      total: null,
      count: 0,
    });
  });
});
