import { createContext, useContext, useSyncExternalStore } from "react";

export type ShellLayout = "mobile" | "tablet" | "desktop";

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

  if (!mobile || !desktop) return "desktop";

  if (mobile.matches) return "mobile";

  return desktop.matches ? "desktop" : "tablet";
}

export const LayoutOverride = createContext<ShellLayout | undefined>(undefined);

export function useLayout(): ShellLayout {
  const forced = useContext(LayoutOverride);
  const measured = useSyncExternalStore<ShellLayout>(subscribe, snapshot, () => "desktop");

  return forced ?? measured;
}
