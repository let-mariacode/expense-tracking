/** Colour themes. Dark is the default; see src/tokens.css. */
export const THEMES = ["dark", "light"] as const;

export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = "dark";

/** A UI preference only; no personal or sensitive data. */
export const THEME_STORAGE_KEY = "expense-tracking.theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/** The saved theme, or the default when nothing valid is saved or storage is blocked. */
export function readStoredTheme(): Theme {
  try {
    const stored = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);

    return isTheme(stored) ? stored : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

const listeners = new Set<() => void>();

/** For useSyncExternalStore: called when the theme changes. */
export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

/** The theme currently on <html>; dark when none is set. */
export function currentTheme(): Theme {
  return document.documentElement.dataset["theme"] === "light" ? "light" : "dark";
}

/** What the person chose: a theme, or "auto" to follow the system. */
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

/** While "auto" is chosen, the system switching between light and dark repaints the app. */
function watchSystem(): void {
  if (watching) return;

  const query = systemQuery();

  if (!query) return;

  watching = true;
  query.addEventListener("change", () => {
    if (currentPreference() === "auto") paint();
  });
}

/** The saved choice (a theme or "auto"). */
export function currentPreference(): ThemePreference {
  preference ??= readStoredPreference();

  return preference;
}

/** Sets <html data-theme> and remembers the choice. */
export function applyTheme(choice: ThemePreference): void {
  preference = choice;
  watchSystem();
  paint();

  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // Not remembered when storage is blocked; the theme still applies.
  }
}

/** Applies the saved theme without writing anything back. Called once at start-up. */
export function initTheme(): Theme {
  preference = readStoredPreference();
  watchSystem();
  paint();

  return resolve(preference);
}
