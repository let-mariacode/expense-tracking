import { describe, expect, it } from "vitest";
import { inferOpeningBalance } from "./opening-balance.js";
import type { RowOutcome } from "./types.js";

const row = (iso: string, amount: string, balanceAfter?: string): RowOutcome => ({
  kind: "transaction",
  rowNumber: 1,
  transaction: {
    occurredAt: new Date(iso),
    amount,
    currency: "UAH",
    settlementAmount: amount,
    description: "x",
  },
  raw: [],
  balanceAfter,
});

describe("inferOpeningBalance", () => {
  it("is the balance after the oldest row minus its amount, whatever the file order", () => {
    // newest first, as PrivatBank writes it
    const outcomes = [
      row("2026-11-28T00:00:00Z", "-1.00", "20"),
      row("2026-09-10T00:00:00Z", "-5.00", "10"),
      row("2026-09-09T00:00:00Z", "-15.00", "15"),
    ];

    expect(inferOpeningBalance(outcomes, "UAH")).toBe("30.00");
  });

  it("is undefined without balances, with a tie for the oldest moment, or with no rows", () => {
    expect(inferOpeningBalance([row("2026-09-09T00:00:00Z", "-1.00")], "UAH")).toBeUndefined();

    expect(
      inferOpeningBalance(
        [row("2026-09-09T00:00:00Z", "-1.00", "9"), row("2026-09-09T00:00:00Z", "-2.00", "7")],
        "UAH",
      ),
    ).toBeUndefined();

    expect(inferOpeningBalance([], "UAH")).toBeUndefined();
  });

  it("ignores rows that are not transactions", () => {
    const skipped: RowOutcome = {
      kind: "skipped",
      rowNumber: 2,
      code: "zero_amount",
      message: "",
      raw: [],
    };

    expect(inferOpeningBalance([skipped, row("2026-09-09T00:00:00Z", "-1.00", "9")], "UAH")).toBe(
      "10.00",
    );
  });
});
