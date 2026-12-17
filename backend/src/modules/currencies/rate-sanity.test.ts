import { describe, expect, it } from "vitest";

import { rate } from "../../test/rates.js";

import { findRateJumps } from "./rate-sanity.js";

const neighbours = (entries: [string, string][]) =>
  new Map(entries.map(([currency, value]) => [currency, { rate: value, date: "2026-12-09" }]));

describe("findRateJumps", () => {
  it("reports a rate that moved by more than 30% against the neighbouring day", () => {
    const jumps = findRateJumps([rate("USD", "60")], neighbours([["USD", "45"]]));

    expect(jumps).toEqual([
      {
        currency: "USD",
        rate: "60",
        neighbourRate: "45",
        neighbourDate: "2026-12-09",
        change: "0.3333",
      },
    ]);
  });

  it("reports drops too", () => {
    expect(findRateJumps([rate("USD", "30")], neighbours([["USD", "45"]]))).toHaveLength(1);
  });

  it("accepts ordinary daily moves, the 30% edge itself, and currencies with no neighbour", () => {
    expect(findRateJumps([rate("USD", "45.25")], neighbours([["USD", "45.15"]]))).toEqual([]);
    expect(findRateJumps([rate("USD", "58.5")], neighbours([["USD", "45"]]))).toEqual([]);
    expect(findRateJumps([rate("EUR", "100")], neighbours([["USD", "45"]]))).toEqual([]);
  });
});
