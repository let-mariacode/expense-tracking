import { addDays, daysInRange, isCalendarDay, startOfMonth } from "@/lib/dates.ts";

export const PRESETS = ["thisMonth", "lastMonth", "last30", "thisYear"] as const;

export type Preset = (typeof PRESETS)[number];

/** The backend's limits (docs/phase-3-analytics.md). */
export const MAX_RANGE_DAYS = 1830;

export const MAX_DAILY_RANGE_DAYS = 366;

export interface DayRange {
  from: string;
  to: string;
}

/** The days of a preset, counted in the user's time zone: `today` is that zone's current day. */
export function presetRange(preset: Preset, today: string): DayRange {
  switch (preset) {
    case "thisMonth":
      return { from: startOfMonth(today), to: today };

    case "lastMonth":
      return { from: startOfMonth(today, -1), to: addDays(startOfMonth(today), -1) };

    case "last30":
      return { from: addDays(today, -29), to: today };

    case "thisYear":
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
}

export type RangeProblem = "invalid" | "reversed" | "tooLong";

/** Why a range cannot be asked for, or null when it can. */
export function rangeProblem(range: DayRange): RangeProblem | null {
  if (!isCalendarDay(range.from) || !isCalendarDay(range.to)) return "invalid";

  if (range.from > range.to) return "reversed";

  return daysInRange(range.from, range.to) > MAX_RANGE_DAYS ? "tooLong" : null;
}

/** Months once a range is too long for a point per day. */
export function allowedInterval(range: DayRange, wanted: "day" | "month"): "day" | "month" {
  return wanted === "day" && daysInRange(range.from, range.to) > MAX_DAILY_RANGE_DAYS
    ? "month"
    : wanted;
}
