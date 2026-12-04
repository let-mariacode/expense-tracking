interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);

  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });

    formatters.set(timeZone, formatter);
  }

  return formatter;
}

/** Offset of the zone from UTC at an instant, in milliseconds (positive east of UTC). */
function offsetAt(instantMs: number, timeZone: string): number {
  const parts = formatterFor(timeZone).formatToParts(new Date(instantMs));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);

  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );

  // The formatter has no milliseconds: compare at whole seconds.
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * The instant at which the wall clock of `timeZone` shows the given time.
 *
 * - A time that happens twice (the clocks go back) is read as its first
 *   occurrence, the earlier instant.
 * - A time that never happens (the clocks go forward) is read with the offset
 *   from before the change, so it lands just after the gap.
 */
export function zonedTimeToUtc(local: LocalTime, timeZone: string): Date {
  const wall = Date.UTC(
    local.year,
    local.month - 1,
    local.day,
    local.hour,
    local.minute,
    local.second,
  );

  // Offsets on both sides of any change within a day of the wall time.
  const before = offsetAt(wall - 86_400_000, timeZone);
  const after = offsetAt(wall + 86_400_000, timeZone);

  const candidates = [...new Set([before, after])]
    .map((offset) => wall - offset)
    .filter((instant) => offsetAt(instant, timeZone) === wall - instant)
    .toSorted((a, b) => a - b);

  const first = candidates[0];

  if (first !== undefined) return new Date(first);

  // In the gap: use the offset that was in force before it.
  return new Date(wall - before);
}
