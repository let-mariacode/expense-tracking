import { describe, expect, it } from "vitest";

import { addDays, daysInRange, isCalendarDay, startOfMonth, todayIn } from "./dates.ts";

describe("calendar days", () => {
  it("todayIn gives the day in the zone, not in UTC", () => {
    const instant = new Date("2026-12-01T22:30:00Z");

    expect(todayIn("Europe/Kyiv", instant)).toBe("2026-12-02");
    expect(todayIn("UTC", instant)).toBe("2026-12-01");
    expect(todayIn("America/New_York", instant)).toBe("2026-12-01");
  });

  it("addDays crosses months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(addDays("2026-12-15", -29)).toBe("2026-11-16");
  });

  it("startOfMonth moves by whole months", () => {
    expect(startOfMonth("2026-12-15")).toBe("2026-12-01");
    expect(startOfMonth("2026-12-15", -1)).toBe("2026-11-01");
    expect(startOfMonth("2026-01-31", -1)).toBe("2025-12-01");
    expect(startOfMonth("2026-12-15", 1)).toBe("2027-01-01");
  });

  it("daysInRange counts both ends and gives 0 for a bad range", () => {
    expect(daysInRange("2026-12-01", "2026-12-01")).toBe(1);
    expect(daysInRange("2026-12-01", "2026-12-31")).toBe(31);
    expect(daysInRange("2026-12-31", "2026-12-01")).toBe(0);
    expect(daysInRange("", "2026-12-01")).toBe(0);
  });

  it("isCalendarDay accepts only real dates", () => {
    expect(isCalendarDay("2028-02-29")).toBe(true);
    expect(isCalendarDay("2026-02-29")).toBe(false);
    expect(isCalendarDay("2026-2-9")).toBe(false);
    expect(isCalendarDay("2026-13-01")).toBe(false);
    expect(isCalendarDay("")).toBe(false);
  });
});
