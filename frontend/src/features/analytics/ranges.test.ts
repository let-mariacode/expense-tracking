import { describe, expect, it } from "vitest";
import { allowedInterval, presetRange, rangeProblem } from "./ranges.ts";

describe("presetRange", () => {
  it("this month runs from the 1st to today", () => {
    expect(presetRange("thisMonth", "2026-12-15")).toEqual({
      from: "2026-12-01",
      to: "2026-12-15",
    });
  });

  it("last month is the whole previous month", () => {
    expect(presetRange("lastMonth", "2026-12-15")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    });
  });

  it("last month crosses the year boundary and knows leap years", () => {
    expect(presetRange("lastMonth", "2027-01-03")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(presetRange("lastMonth", "2028-03-10")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
  });

  it("last 30 days includes today", () => {
    expect(presetRange("last30", "2026-12-15")).toEqual({ from: "2026-11-16", to: "2026-12-15" });
    expect(presetRange("last30", "2027-01-05")).toEqual({ from: "2026-12-07", to: "2027-01-05" });
  });

  it("this year starts on 1 January", () => {
    expect(presetRange("thisYear", "2026-12-15")).toEqual({ from: "2026-01-01", to: "2026-12-15" });
  });
});

describe("rangeProblem", () => {
  it("accepts a normal range, a single day and the longest allowed range", () => {
    expect(rangeProblem({ from: "2026-12-01", to: "2026-12-31" })).toBeNull();
    expect(rangeProblem({ from: "2026-12-01", to: "2026-12-01" })).toBeNull();
    expect(rangeProblem({ from: "2022-01-01", to: "2026-12-31" })).toBeNull();
  });

  it("rejects missing and impossible dates", () => {
    expect(rangeProblem({ from: "", to: "2026-12-31" })).toBe("invalid");
    expect(rangeProblem({ from: "2026-02-30", to: "2026-03-01" })).toBe("invalid");
    expect(rangeProblem({ from: "2026-13-45", to: "2026-12-31" })).toBe("invalid");
  });

  it("rejects a reversed range and one that is too long", () => {
    expect(rangeProblem({ from: "2026-12-31", to: "2026-12-01" })).toBe("reversed");
    expect(rangeProblem({ from: "2020-01-01", to: "2026-12-31" })).toBe("tooLong");
  });
});

describe("allowedInterval", () => {
  it("keeps days up to 366 days and switches to months beyond", () => {
    expect(allowedInterval({ from: "2025-12-01", to: "2026-12-01" }, "day")).toBe("day");
    expect(allowedInterval({ from: "2025-11-30", to: "2026-12-01" }, "day")).toBe("month");
  });

  it("never turns months into days", () => {
    expect(allowedInterval({ from: "2026-12-01", to: "2026-12-02" }, "month")).toBe("month");
  });
});
