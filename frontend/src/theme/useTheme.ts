import { useSyncExternalStore } from "react";
import { currentTheme, subscribeTheme, type Theme } from "./theme.ts";

/** The active theme, kept in step with every switcher. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, currentTheme, () => "dark");
}
