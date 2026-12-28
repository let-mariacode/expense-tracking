export const THEMES = ["dark", "light"] as const;

export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = "dark";

export const THEME_STORAGE_KEY = "expense-tracking.theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

export function readStoredTheme(): Theme {
  try {
    const stored = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);

    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const listeners = new Set<() => void>();

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

export function currentTheme(): Theme {
  return document.documentElement.dataset["theme"] === "light" ? "light" : "dark";
}

export const THEME_PREFERENCES = ["dark", "light", "auto"] as const;

export type ThemePreference = (typeof THEME_PREFERENCES)[number];

function isPreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

function readStoredPreference(): ThemePreference {
  try {
    const stored = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);

    return isPreference(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function systemQuery(): MediaQueryList | undefined {
  return typeof globalThis.matchMedia === "function"
    ? globalThis.matchMedia("(prefers-color-scheme: light)")
    : undefined;
}

let preference: ThemePreference | undefined;

let watching = false;

function resolve(choice: ThemePreference): Theme {
  if (choice !== "auto") return choice;

  return systemQuery()?.matches ? "light" : "dark";
}

function paint(): void {
  document.documentElement.dataset["theme"] = resolve(currentPreference());

  for (const listener of listeners) listener();
}

function watchSystem(): void {
  if (watching) return;

  const query = systemQuery();

  if (!query) return;

  watching = true;

  query.addEventListener("change", () => {
    if (currentPreference() === "auto") paint();
  });
}

export function currentPreference(): ThemePreference {
  preference ??= readStoredPreference();

  return preference;
}

export function applyTheme(choice: ThemePreference): void {
  preference = choice;
  watchSystem();
  paint();

  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, choice);
  } catch {}
}

export function initTheme(): Theme {
  preference = readStoredPreference();
  watchSystem();
  paint();

  return resolve(preference);
}
