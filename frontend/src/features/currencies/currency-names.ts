import type { TFunction } from "i18next";

import type { Language } from "@/i18n/index.ts";

export function currencyName(code: string, language: Language, t: TFunction): string {
  const key = `currencies.names.${code}`;

  const explicit = t(key as "currencies.names.SLE", { defaultValue: "" });

  if (explicit) return explicit;

  const name = new Intl.DisplayNames([language], { type: "currency", fallback: "none" }).of(code);

  return name && name !== code ? name : code;
}

export function currencyLabel(code: string, language: Language, t: TFunction): string {
  const name = currencyName(code, language, t);

  return name === code ? code : `${code} — ${name}`;
}
