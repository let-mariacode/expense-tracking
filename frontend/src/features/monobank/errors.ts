import type { TranslationKey } from "@/i18n/index.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

const ERRORS: Record<string, TranslationKey> = {
  invalid_monobank_token: "monobank.errors.invalid_token",
  monobank_rate_limited: "monobank.errors.rate_limited",
  monobank_unavailable: "monobank.errors.unavailable",
  queue_unavailable: "monobank.errors.queue_unavailable",
};

export function monobankErrorKey(error: unknown): TranslationKey {
  const code = (error as { code?: string }).code;

  return (code ? ERRORS[code] : undefined) ?? errorMessageKey(error);
}
