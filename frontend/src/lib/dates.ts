/**
 * The API speaks UTC ISO 8601; date inputs speak the browser's local time.
 * These convert between the two.
 */
const pad = (value: number) => String(value).padStart(2, "0");

/** Value for an <input type="datetime-local">. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);

  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** ISO instant of a local "YYYY-MM-DDTHH:mm" value, or null when it is not one. */
export function fromLocalInput(value: string): string | null {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Local midnight at the start of a "YYYY-MM-DD" day, optionally days later. */
export function startOfDay(day: string, plusDays = 0): string | undefined {
  const date = new Date(`${day}T00:00:00`);

  if (Number.isNaN(date.getTime())) return undefined;

  date.setDate(date.getDate() + plusDays);

  return date.toISOString();
}

/**
 * Calendar days ("YYYY-MM-DD") in a given IANA time zone. Analytics buckets
 * transactions into the days of the user's own time zone, not the browser's, so
 * "today" and the month boundaries are computed there too.
 */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  // The en-CA locale formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** The day `count` days after (or, when negative, before) a "YYYY-MM-DD" day. */
export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + count);

  return date.toISOString().slice(0, 10);
}

/** The first day of the month `count` months after the month of a "YYYY-MM-DD" day. */
export function startOfMonth(day: string, count = 0): string {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);

  date.setUTCMonth(date.getUTCMonth() + count);

  return date.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included; 0 when `to` is before `from`. */
export function daysInRange(from: string, to: string): number {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;

  return Number.isNaN(days) || days < 1 ? 0 : days;
}

/** True for a real calendar day written as YYYY-MM-DD. */
export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
