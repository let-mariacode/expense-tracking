import { z } from "zod";
import type { TranslationKey } from "@/i18n/index.ts";

/**
 * Same rules as the backend (docs/auth.md), checked before sending. Messages
 * are translation keys, translated where they are shown.
 */
const message = (key: TranslationKey) => key;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email(message("validation.emailInvalid")).max(254, message("validation.emailInvalid")));

export const newPasswordSchema = z
  .string()
  .min(8, message("validation.passwordTooShort"))
  .max(128, message("validation.passwordTooLong"));

export const loginFormSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(1, message("validation.passwordRequired"))
    .max(128, message("validation.passwordTooLong")),
});

export const registerFormSchema = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  base_currency: z.string().regex(/^[A-Z]{3}$/, message("validation.currencyRequired")),
});

/** First message key per top-level field. */
export function issuesByField(error: z.ZodError): Record<string, TranslationKey> {
  const result: Record<string, TranslationKey> = {};

  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");

    result[field] ??= issue.message as TranslationKey;
  }

  return result;
}
