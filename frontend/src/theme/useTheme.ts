import { useSyncExternalStore } from "react";

import {
  currentPreference,
  currentTheme,
  subscribeTheme,
  type Theme,
  type ThemePreference,
} from "./theme.ts";

export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "dark");
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeTheme, currentPreference, () => "dark");
}
