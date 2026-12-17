import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";

import { formatWhen } from "./view.ts";

const t = ((key: string) => key) as unknown as TFunction;

const now = new Date(2026, 11, 10, 12, 0).getTime();

const at = (hour: number, minute: number, day = 10) =>
  new Date(2026, 11, day, hour, minute).toISOString();

describe("formatWhen", () => {
  it("says just now within the first minute", () => {
    expect(formatWhen(new Date(now - 30_000).toISOString(), "en", now, t)).toBe(
      "notifications.justNow",
    );
  });

  it("counts minutes and then hours", () => {
    expect(formatWhen(at(11, 50), "en", now, t)).toContain("10");
    expect(formatWhen(at(10, 0), "en", now, t)).toContain("2");
  });

  it("gives the clock time for earlier today and yesterday", () => {
    expect(formatWhen(at(8, 0), "en", now, t)).toMatch(/^today, 0?8:00/);
    expect(formatWhen(at(20, 15, 9), "en", now, t)).toMatch(/^yesterday, /);
  });

  it("gives the date for older ones", () => {
    expect(formatWhen(at(9, 0, 3), "en", now, t)).toMatch(/Dec 3/);
  });
});
