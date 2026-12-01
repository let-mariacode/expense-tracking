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
