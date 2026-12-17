import { z } from "zod";

export const DEFAULT_TIME_ZONE = "Europe/Kyiv";

const TIME_ZONE_SHAPE = /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/;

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
