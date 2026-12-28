export const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (value: number) => String(value).padStart(2, "0");

export function toLocalInput(iso: string): string {
  const date = new Date(iso);

  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

  return `${day}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromLocalInput(value: string): string | null {
  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function startOfDay(day: string, plusDays = 0): string | undefined {
  const date = new Date(`${day}T00:00:00`);

  if (Number.isNaN(date.getTime())) return undefined;

  date.setDate(date.getDate() + plusDays);

  return date.toISOString();
}

export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);

  date.setUTCDate(date.getUTCDate() + count);

  return date.toISOString().slice(0, 10);
}

export function startOfMonth(day: string, count = 0): string {
  const date = new Date(`${day.slice(0, 7)}-01T00:00:00Z`);

  date.setUTCMonth(date.getUTCMonth() + count);

  return date.toISOString().slice(0, 10);
}

export function daysInRange(from: string, to: string): number {
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;

  return Number.isNaN(days) || days < 1 ? 0 : days;
}

export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const date = new Date(`${value}T00:00:00Z`);

  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
