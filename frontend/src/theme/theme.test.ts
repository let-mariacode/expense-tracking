import { afterEach, describe, expect, it, vi } from "vitest";

import { applyTheme, DEFAULT_THEME, initTheme, THEME_STORAGE_KEY } from "./theme.ts";

afterEach(() => {
  delete document.documentElement.dataset["theme"];
});

describe("theme", () => {
  it("is dark when nothing is saved", () => {
    expect(initTheme()).toBe(DEFAULT_THEME);
    expect(document.documentElement.dataset["theme"]).toBe("dark");
  });

  it("applies and remembers a chosen theme", () => {
    applyTheme("light");

    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
    expect(initTheme()).toBe("light");
  });

  it("ignores an invalid saved value", () => {
    localStorage.setItem(THEME_STORAGE_KEY, "sepia");

    expect(initTheme()).toBe("dark");
  });

  it("follows the system while auto is chosen, and remembers auto", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: () => undefined,
    }));

    applyTheme("auto");

    expect(document.documentElement.dataset["theme"]).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("auto");
    expect(initTheme()).toBe("light");

    vi.unstubAllGlobals();
  });
});
