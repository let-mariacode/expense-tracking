import { describe, expect, it } from "vitest";

import type { Transaction } from "@/api/schemas.ts";

import { evaluateSplit, initialDrafts, MAX_PARTS, type DraftPart } from "./splits.ts";

const tx = (over: Partial<Transaction> = {}) =>
  ({
    id: "t1",
    settlement_amount: "-100.00",
    settlement_currency: "UAH",
    category_id: "cat-home",
    splits: [],
    ...over,
  }) as Transaction;

const draft = (amount: string, categoryId = "", note = ""): DraftPart => ({
  amount,
  categoryId,
  note,
});

describe("initialDrafts", () => {
  it("starts with two empty rows for an undivided purchase", () => {
    expect(initialDrafts(tx())).toEqual([draft(""), draft("")]);
  });

  it("shows the saved parts as positive amounts", () => {
    const saved = tx({
      splits: [
        { id: "a", amount: "-60.00", category_id: "c1", note: "food" },
        { id: "b", amount: "-40.00", category_id: null, note: "" },
      ],
    });

    expect(initialDrafts(saved)).toEqual([draft("60.00", "c1", "food"), draft("40.00")]);
  });
});

describe("evaluateSplit", () => {
  it("sends the remainder as a part in the original category", () => {
    const result = evaluateSplit(tx(), [draft("60", "c1"), draft("")], 2);

    expect(result.remainder).toBe("40");
    expect(result.problem).toBeNull();

    expect(result.parts).toEqual([
      { amount: "-60", category_id: "c1", note: "" },
      { amount: "-40", category_id: "cat-home", note: "" },
    ]);
  });

  it("sends no remainder part when the parts cover everything", () => {
    const result = evaluateSplit(tx(), [draft("60", "c1"), draft("40", "c2")], 2);

    expect(result.remainder).toBe("0");
    expect(result.parts.map((part) => part.amount)).toEqual(["-60", "-40"]);
    expect(result.problem).toBeNull();
  });

  it("adds decimals exactly: 0.10 + 0.20 leaves nothing of 0.30", () => {
    const result = evaluateSplit(
      tx({ settlement_amount: "-0.30" }),
      [draft("0.10", "c1"), draft("0.2", "c2")],
      2,
    );

    expect(result.remainder).toBe("0");
    expect(result.problem).toBeNull();
  });

  it("accepts a decimal comma", () => {
    const result = evaluateSplit(tx(), [draft("12,50", "c1"), draft("")], 2);

    expect(result.parts[0]?.amount).toBe("-12.50");
    expect(result.remainder).toBe("87.5");
  });

  it("refuses parts that add up to more than the purchase", () => {
    const result = evaluateSplit(tx(), [draft("70"), draft("40")], 2);

    expect(result.problem).toBe("over");
    expect(result.remainder).toBe("-10");
  });

  it("needs two parts in total", () => {
    expect(evaluateSplit(tx(), [draft("100", "c1"), draft("")], 2).problem).toBe("needTwo");
    expect(evaluateSplit(tx(), [draft(""), draft("")], 2).problem).toBe("needTwo");
  });

  it("flags amounts that are not amounts or have too many decimals", () => {
    expect(evaluateSplit(tx(), [draft("abc"), draft("")], 2).problem).toBe("invalidAmount");
    expect(evaluateSplit(tx(), [draft("1.234"), draft("")], 2).problem).toBe("invalidAmount");
    expect(evaluateSplit(tx(), [draft("-5"), draft("")], 2).problem).toBe("invalidAmount");
    expect(evaluateSplit(tx(), [draft("0"), draft("")], 2).problem).toBe("invalidAmount");
  });

  it("keeps the sign of an income", () => {
    const result = evaluateSplit(tx({ settlement_amount: "100.00" }), [draft("30", "c1")], 2);

    expect(result.parts.map((part) => part.amount)).toEqual(["30", "70"]);
  });

  it("limits the number of parts, counting the remainder", () => {
    const many = Array.from({ length: MAX_PARTS }, () => draft("1", "c1"));

    expect(evaluateSplit(tx(), many, 2).problem).toBe("tooMany");
    expect(evaluateSplit(tx(), many.slice(0, MAX_PARTS - 1), 2).problem).toBeNull();
  });

  it("trims notes and sends no category for an empty choice", () => {
    const result = evaluateSplit(tx(), [draft("10", "", "  gift  "), draft("")], 2);

    expect(result.parts[0]).toEqual({ amount: "-10", category_id: null, note: "gift" });
  });
});
