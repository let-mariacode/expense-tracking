import { z } from "zod";
import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { timeZoneSchema } from "../../shared/validation/timezone.js";

export const userResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  base_currency: z.string(),
  timezone: z.string().describe("IANA time zone used for daily and monthly analytics"),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

/** Base currency and time zone are editable for now; see docs/auth.md (email/password changes). */
export const updateMeBodySchema = z
  .object({ base_currency: currencyCodeSchema.optional(), timezone: timeZoneSchema.optional() })
  .strict();

export function toUserResponse(user: UserRow): UserResponse {
  return {
    id: user.id,
    email: user.email,
    base_currency: user.baseCurrency,
    timezone: user.timezone,
    created_at: user.createdAt.toISOString(),
    updated_at: user.updatedAt.toISOString(),
  };
}
