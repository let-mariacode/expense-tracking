import { createInstance, type i18n as I18n, type ParseKeys } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import uk from "./locales/uk.json";

/**
 * UI languages. See docs/phase-0-foundations.md (Internationalisation).
 * Translations live in ./locales/<language>.json; both files must have the
 * same keys (checked by i18n.test.ts).
 */
export const LANGUAGES = ["en", "uk"] as const;

export type Language = (typeof LANGUAGES)[number];

/** A UI preference only; no personal or sensitive data. */
export const LANGUAGE_STORAGE_KEY = "expense-tracking.language";

export const resources = {
  en: { translation: en },
  uk: { translation: uk },
} as const;

/** Any translation key, for keys chosen at run time (error codes, validation messages). */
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

/** Ukrainian when the browser language starts with "uk", English otherwise. */
export function languageFromBrowser(browserLanguage: string | undefined): Language {
  return browserLanguage?.toLowerCase().startsWith("uk") ? "uk" : "en";
}

function readStoredLanguage(): Language | undefined {
  try {
    const stored = globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY);

    return isLanguage(stored) ? stored : undefined;
  } catch {
    // Storage can be blocked (privacy settings); fall back to the browser language.
    return undefined;
  }
}

function storeLanguage(language: Language): void {
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // Not remembered when storage is blocked; the app still works.
  }
}

/** The saved choice if there is one, otherwise the browser language. */
export function detectLanguage(): Language {
  return readStoredLanguage() ?? languageFromBrowser(globalThis.navigator?.language);
}

/**
 * Creates the i18next instance for one app instance. Resources are bundled,
 * so initialisation is synchronous and the first render is already
 * translated. Changing the language saves it and updates <html lang>.
 */
export function createI18n(language: Language = detectLanguage()): I18n {
  const i18n = createInstance();

  void i18n.use(initReactI18next).init({
    resources,
    lng: language,
    fallbackLng: "en",
    supportedLngs: LANGUAGES,
    initAsync: false,
    // React already escapes rendered text.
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

/** Keeps <html lang> (screen readers, hyphenation, spell check) and the tab title in sync. */
function applyToDocument(i18n: I18n, language: Language): void {
  document.documentElement.lang = language;
  document.title = i18n.t("common.appName");
}

/** The instance's current language, narrowed to a supported one. */
export function activeLanguage(i18n: I18n): Language {
  return isLanguage(i18n.language) ? i18n.language : "en";
}
