import { describe, expect, it } from "vitest";
import {
  createI18n,
  detectLanguage,
  LANGUAGE_STORAGE_KEY,
  languageFromBrowser,
  resources,
} from "./index.ts";
import en from "./locales/en.json";
import uk from "./locales/uk.json";

type Tree = { [key: string]: string | Tree };

/** Every leaf as "a.b.c" -> value. */
function leaves(tree: Tree, prefix = ""): Map<string, string> {
  const result = new Map<string, string>();

  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;

    if (typeof value === "string") {
      result.set(path, value);
    } else {
      for (const [childPath, childValue] of leaves(value, path)) result.set(childPath, childValue);
    }
  }

  return result;
}

const variables = (text: string) =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).toSorted();

describe("translation files", () => {
  const enLeaves = leaves(en);
  const ukLeaves = leaves(uk);

  it("have exactly the same keys", () => {
    expect([...ukLeaves.keys()].toSorted()).toEqual([...enLeaves.keys()].toSorted());
  });

  it("have no empty messages", () => {
    for (const [key, value] of [...enLeaves, ...ukLeaves]) {
      expect(value.trim(), key).not.toBe("");
    }
  });

  it("use the same interpolation variables in both languages", () => {
    for (const [key, value] of enLeaves) {
      expect(variables(ukLeaves.get(key) ?? ""), key).toEqual(variables(value));
    }
  });

  it("are registered for both languages", () => {
    expect(Object.keys(resources).toSorted()).toEqual(["en", "uk"]);
  });
});

describe("language detection", () => {
  it.each([
    ["uk", "uk"],
    ["uk-UA", "uk"],
    ["UK-ua", "uk"],
    ["en-US", "en"],
    ["ru-RU", "en"],
    ["de", "en"],
    [undefined, "en"],
  ])("maps browser language %s to %s", (browser, expected) => {
    expect(languageFromBrowser(browser)).toBe(expected);
  });

  it("prefers the saved choice over the browser language", () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, "uk");

    expect(detectLanguage()).toBe("uk");
  });

  it("ignores an unknown saved value", () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, "fr");

    // jsdom reports en-US.
    expect(detectLanguage()).toBe("en");
  });
});

describe("createI18n", () => {
  it("translates synchronously and sets <html lang>", () => {
    const i18n = createI18n("uk");

    expect(i18n.t("auth.login.title")).toBe("Вхід");
    expect(document.documentElement.lang).toBe("uk");
  });

  it("saves the choice and updates <html lang> when the language changes", async () => {
    const i18n = createI18n("en");

    expect(document.documentElement.lang).toBe("en");

    await i18n.changeLanguage("uk");

    expect(i18n.t("nav.logout")).toBe("Вийти");
    expect(document.documentElement.lang).toBe("uk");
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("uk");
  });

  it("interpolates without HTML-escaping (React escapes)", () => {
    const i18n = createI18n("en");

    expect(i18n.t("profile.baseCurrency.updated", { currency: "<b>" })).toBe(
      "Base currency updated to <b>.",
    );
  });
});

describe("document title", () => {
  it("follows the language", async () => {
    const i18n = createI18n("en");

    expect(document.title).toBe("Expense Tracking");

    await i18n.changeLanguage("uk");

    expect(document.title).toBe("Облік витрат");
  });
});
