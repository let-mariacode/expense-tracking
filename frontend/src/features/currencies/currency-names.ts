import type { TFunction } from "i18next";
import type { Language } from "@/i18n/index.ts";

/**
 * Display name of a currency in the app language (not the browser locale).
 * Explicit names in the translation files (`currencies.names.<CODE>`) win:
 * they cover codes that some browsers' ICU data does not name yet (SLE, VED,
 * XCG, ZWG). Otherwise Intl.DisplayNames in the app language; the code itself
 * as a last resort.
 */
export function currencyName(code: string, language: Language, t: TFunction): string {
  const key = `currencies.names.${code}`;
  const explicit = t(key as "currencies.names.SLE", { defaultValue: "" });

  if (explicit) return explicit;

  const name = new Intl.DisplayNames([language], { type: "currency", fallback: "none" }).of(code);

  return name && name !== code ? name : code;
}

/** "UAH — Ukrainian Hryvnia", or just the code when no name is known. */
export function currencyLabel(code: string, language: Language, t: TFunction): string {
  const name = currencyName(code, language, t);

  return name === code ? code : `${code} — ${name}`;
}
