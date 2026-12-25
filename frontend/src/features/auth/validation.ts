import { z } from "zod";

import type { TranslationKey } from "@/i18n/index.ts";

import { isWeakPassword } from "./password-rules.ts";

const message = (key: TranslationKey) => key;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email(message("validation.emailInvalid")).max(254, message("validation.emailInvalid")));

export const newPasswordSchema = z
  .string()
  .min(8, message("validation.passwordTooShort"))
  .max(128, message("validation.passwordTooLong"))
  .refine((password) => !isWeakPassword(password), message("validation.passwordTooWeak"));

export const codeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, message("validation.codeInvalid"));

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

export function issuesByField(error: z.ZodError): Record<string, TranslationKey> {
  const result: Record<string, TranslationKey> = {};

  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");

    result[field] ??= issue.message as TranslationKey;
  }

  return result;
}
