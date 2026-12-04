import { z } from "zod";

/** The time zone a new user gets (decided 2026-12-03, Q13). */
export const DEFAULT_TIME_ZONE = "Europe/Kyiv";

/**
 * "UTC", or an IANA "Area/Location" name such as "Europe/Kyiv". Offsets such as
 * "+03:00" are refused on purpose: PostgreSQL reads them with the opposite sign.
 */
const TIME_ZONE_SHAPE = /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/;

/** True when the runtime knows the zone. The database is asked as well before it is stored. */
export function isKnownTimeZone(value: string): boolean {
  if (!TIME_ZONE_SHAPE.test(value)) return false;

  try {
    return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
}

export const timeZoneSchema = z
  .string()
  .max(64)
  .refine(isKnownTimeZone, "Must be an IANA time zone such as Europe/Kyiv")
  .describe("IANA time zone name");
