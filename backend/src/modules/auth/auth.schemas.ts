import { z } from "zod";

import { currencyCodeSchema, DEFAULT_BASE_CURRENCY } from "../../shared/validation/currency.js";
import { emailSchema } from "../../shared/validation/email.js";
import { weakPasswordReason } from "../../shared/validation/password-rules.js";
import { userResponseSchema } from "../users/users.schemas.js";

import type { IssuedTokens } from "./auth.service.js";
import { MAIL_LANGUAGES } from "./password-reset.mail.js";

export const passwordSchema = z
  .string()
  .min(8, "Must be at least 8 characters")
  .max(128, "Must be at most 128 characters")
  .superRefine((password, context) => {
    const reason = weakPasswordReason(password);

    if (reason) context.addIssue({ code: "custom", message: reason });
  });

export const registerBodySchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    base_currency: currencyCodeSchema.default(DEFAULT_BASE_CURRENCY),
    language: z.enum(MAIL_LANGUAGES).default("uk"),
  })
  .strict();

export const loginBodySchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1).max(128),
  })
  .strict();

export const changePasswordBodySchema = z
  .object({
    current_password: z.string().min(1).max(128),
    new_password: passwordSchema,
  })
  .strict();

export const passwordResetBodySchema = z
  .object({ email: emailSchema, language: z.enum(MAIL_LANGUAGES).default("uk") })
  .strict();

export const passwordResetConfirmBodySchema = z
  .object({ token: z.string().min(1).max(200), new_password: passwordSchema })
  .strict();

export const verifyEmailBodySchema = z
  .object({ token: z.string().min(1).max(200), language: z.enum(MAIL_LANGUAGES).default("uk") })
  .strict();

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
