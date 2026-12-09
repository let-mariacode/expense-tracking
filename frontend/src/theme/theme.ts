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

/** Sets <html data-theme> and remembers the choice. */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset["theme"] = theme;

  for (const listener of listeners) listener();

  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Not remembered when storage is blocked; the theme still applies.
  }
}

/** Applies the saved theme without writing anything back. Called once at start-up. */
export function initTheme(): Theme {
  const theme = readStoredTheme();

  document.documentElement.dataset["theme"] = theme;

  return theme;
}
