import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { isSystemCategoryName, SYSTEM_CATEGORY_NAMES } from "./system-names.js";

const translated = (language: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../frontend/src/i18n/locales/${language}.json`, import.meta.url),
      "utf8",
    ),
  ).categories.system;

describe("system category names", () => {
  it("are the ones the frontend shows", () => {
    const en = translated("en");
    const uk = translated("uk");

    expect(SYSTEM_CATEGORY_NAMES).toEqual(
      Object.fromEntries(Object.keys(en).map((slug) => [slug, [en[slug], uk[slug]]])),
    );
  });

  it("are matched whatever the case, spacing and apostrophe", () => {
    expect(isSystemCategoryName(["groceries"], "  ПРОДУКТИ ")).toBe(true);
    expect(isSystemCategoryName(["health"], "Здоров'я")).toBe(true);
    expect(isSystemCategoryName(["groceries"], "Продукти на дачу")).toBe(false);
  });
});
