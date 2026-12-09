import { createContext, useContext, useSyncExternalStore } from "react";

export type ShellLayout = "mobile" | "tablet" | "desktop";

// Mobile below 640px, tablet 640 to 1023px, desktop from 1024px.
const MOBILE = "(max-width: 39.99rem)";
const DESKTOP = "(min-width: 64rem)";

function queries(): MediaQueryList[] {
  return typeof window.matchMedia === "function"
    ? [window.matchMedia(MOBILE), window.matchMedia(DESKTOP)]
    : [];
}

function subscribe(onChange: () => void): () => void {
  const lists = queries();

  for (const list of lists) list.addEventListener("change", onChange);

  return () => {
    for (const list of lists) list.removeEventListener("change", onChange);
  };
}

function snapshot(): ShellLayout {
  const [mobile, desktop] = queries();

  // Without matchMedia (tests) the desktop layout is used.
  if (!mobile || !desktop) return "desktop";

  if (mobile.matches) return "mobile";

  return desktop.matches ? "desktop" : "tablet";
}

/** Forces a layout regardless of the window, so Storybook can show all three side by side. */
export const LayoutOverride = createContext<ShellLayout | undefined>(undefined);

/** Which of the three shell layouts fits the window. Only one is ever rendered. */
export function useLayout(): ShellLayout {
  const forced = useContext(LayoutOverride);
  const measured = useSyncExternalStore<ShellLayout>(subscribe, snapshot, () => "desktop");

  return forced ?? measured;
}
