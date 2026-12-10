import { useSyncExternalStore } from "react";
import {
  currentPreference,
  currentTheme,
  subscribeTheme,
  type Theme,
  type ThemePreference,
} from "./theme.ts";

/** The active theme, kept in step with every switcher. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "dark");
}

/** What was chosen: a theme or "auto". */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, currentPreference, () => "dark");
}
