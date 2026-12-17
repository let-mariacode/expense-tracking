import { createInstance, type i18n as I18n, type ParseKeys } from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en.json";
import uk from "./locales/uk.json";

export const LANGUAGES = ["en", "uk"] as const;

export type Language = (typeof LANGUAGES)[number];

export const LANGUAGE_STORAGE_KEY = "expense-tracking.language";

export const resources = {
  en: { translation: en },
  uk: { translation: uk },
} as const;

export type TranslationKey = ParseKeys;

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: (typeof resources)["en"];
  }
}

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value);
}

export function languageFromBrowser(browserLanguage: string | undefined): Language {
  return browserLanguage?.toLowerCase().startsWith("uk") ? "uk" : "en";
}

function readStoredLanguage(): Language | undefined {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);

    return isLanguage(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

function storeLanguage(language: Language): void {
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {}
}

export function detectLanguage(): Language {
  return readStoredLanguage() ?? languageFromBrowser(globalThis.navigator?.language);
}

export function createI18n(language: Language = detectLanguage()): I18n {
  const i18n = createInstance();

  void i18n.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: "en",
    supportedLngs: LANGUAGES,
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });

  applyToDocument(i18n, language);

  i18n.on("languageChanged", (next) => {
    if (!isLanguage(next)) return;

    applyToDocument(i18n, next);
    storeLanguage(next);
  });

  return i18n;
}

function applyToDocument(i18n: I18n, language: Language): void {
  document.documentElement.lang = language;
  document.title = i18n.t("common.appName");
}

export function activeLanguage(i18n: I18n): Language {
  return isLanguage(i18n.language) ? i18n.language : "en";
}
