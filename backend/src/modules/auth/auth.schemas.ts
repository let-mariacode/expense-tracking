import { z } from "zod";
import { currencyCodeSchema, DEFAULT_BASE_CURRENCY } from "../../shared/validation/currency.js";
import { userResponseSchema } from "../users/users.schemas.js";
import type { IssuedTokens } from "./auth.service.js";

/** Trimmed and lowercased before validation, so lookups are case-insensitive. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Must be a valid email address").max(254));

/**
 * Length rules only (NIST SP 800-63B). The upper bound limits hashing cost
 * from oversized inputs.
 */
export const passwordSchema = z
  .string()
  .min(8, "Must be at least 8 characters")
  .max(128, "Must be at most 128 characters");

export const registerBodySchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    base_currency: currencyCodeSchema.default(DEFAULT_BASE_CURRENCY),
  })
  .strict();

export const loginBodySchema = z
  .object({
    email: emailSchema,
    // Not length-checked beyond the cap, so policy changes never lock out old accounts.
    password: z.string().min(1).max(128),
  })
  .strict();

/** The refresh token itself travels only in the HttpOnly cookie, never in a body. */
export const tokensResponseSchema = z.object({
  token_type: z.literal("Bearer"),
  access_token: z.string(),
  expires_in: z.number().int().describe("Access token lifetime in seconds"),
  refresh_token_expires_at: z.iso
    .datetime()
    .describe("When the refresh-token cookie expires; the token itself is not readable by scripts"),
});

export const authResponseSchema = z.object({
  user: userResponseSchema,
  tokens: tokensResponseSchema,
});

export function toTokensResponse(tokens: IssuedTokens): z.infer<typeof tokensResponseSchema> {
  return {
    token_type: "Bearer",
    access_token: tokens.accessToken,
    expires_in: tokens.accessTokenExpiresIn,
    refresh_token_expires_at: tokens.refreshTokenExpiresAt.toISOString(),
  };
}
