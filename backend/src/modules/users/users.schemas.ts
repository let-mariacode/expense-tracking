import { z } from "zod";

import type { UserRow } from "../../infrastructure/database/schema/index.js";
import { currencyCodeSchema } from "../../shared/validation/currency.js";
import { codeSchema } from "../../shared/validation/email-code.js";
import { emailSchema } from "../../shared/validation/email.js";
import { nameSchema } from "../../shared/validation/text.js";
import { timeZoneSchema } from "../../shared/validation/timezone.js";
import { MAIL_LANGUAGES } from "../auth/auth-mail.js";

export const userResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  email_verified: z.boolean(),
  pending_email: z
    .string()
    .nullable()
    .describe("The address a change waits for, until the link sent there is opened"),
  name: z.string().nullable().describe("Display name; null until the user sets one"),
  base_currency: z.string(),
  timezone: z.string().describe("IANA time zone used for daily and monthly analytics"),
  ai_suggestions: z
    .boolean()
    .describe("Whether the AI model may suggest categories for unrecognised merchants"),
  ai_suggestions_answered: z
    .boolean()
    .describe("False until the user has said yes or no to AI suggestions: ask them"),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

export type UserResponse = z.infer<typeof userResponseSchema>;

export const updateMeBodySchema = z
  .object({
    base_currency: currencyCodeSchema.optional(),
    timezone: timeZoneSchema.optional(),
    ai_suggestions: z.boolean().optional(),
    name: nameSchema(100).nullable().optional().describe("null clears the name"),
  })
  .strict();

export const changeEmailBodySchema = z
  .object({
    email: emailSchema,
    current_password: z.string().min(1).max(128),
    language: z.enum(MAIL_LANGUAGES).default("uk"),
  })
  .strict();

export const resendVerificationBodySchema = z
  .object({ language: z.enum(MAIL_LANGUAGES).default("uk") })
  .strict();

export const confirmEmailBodySchema = z
  .object({ code: codeSchema, language: z.enum(MAIL_LANGUAGES).default("uk") })
  .strict();

export const deleteAccountBodySchema = z
  .object({ current_password: z.string().min(1).max(128) })
  .strict();

export function toUserResponse(user: UserRow): UserResponse {
  return {
    id: user.id,
    email: user.email,
    email_verified: user.emailVerifiedAt !== null,
    pending_email: user.pendingEmail,
    name: user.name,
    base_currency: user.baseCurrency,
    timezone: user.timezone,
    ai_suggestions: user.aiSuggestions,
    ai_suggestions_answered: user.aiConsentAt !== null,
    created_at: user.createdAt.toISOString(),
    updated_at: user.updatedAt.toISOString(),
  };
}
