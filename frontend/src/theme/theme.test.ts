import { afterEach, describe, expect, it } from "vitest";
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
});
