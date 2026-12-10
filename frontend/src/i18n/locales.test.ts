import { describe, expect, it } from "vitest";
import en from "./locales/en.json";
import uk from "./locales/uk.json";

function flatten(
  value: unknown,
  prefix = "",
  out: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === "string") {
    out[prefix] = value;
  } else if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  }

  return out;
}

function names(text: string): (string | undefined)[] {
  return [...text.matchAll(/{{s*(w+)/g)].map((match) => match[1]).toSorted();
}

const enFlat = flatten(en);
const ukFlat = flatten(uk);

const PLURAL = /_(zero|one|two|few|many|other)$/;

function pluralBases(flat: Record<string, string>): Map<string, Set<string>> {
  const bases = new Map<string, Set<string>>();

  for (const key of Object.keys(flat)) {
    const match = PLURAL.exec(key);

    if (!match) continue;

    const base = key.slice(0, match.index);

    bases.set(base, (bases.get(base) ?? new Set()).add(match[1] ?? ""));
  }

  return bases;
}

describe("locales", () => {
  it("have the same keys in English and Ukrainian", () => {
    const onlyEn = Object.keys(enFlat).filter((key) => !(key in ukFlat));
    const onlyUk = Object.keys(ukFlat).filter((key) => !(key in enFlat));

    expect({ onlyEn, onlyUk }).toEqual({ onlyEn: [], onlyUk: [] });
  });

  it("have no empty texts", () => {
    const empty = [...Object.entries(enFlat), ...Object.entries(ukFlat)]
      .filter(([, text]) => text.trim() === "")
      .map(([key]) => key);

    expect(empty).toEqual([]);
  });

  it("keep Ukrainian text out of en.json", () => {
    // The language names are shown in their own language on purpose.
    const ownName = new Set(["language.uk"]);

    const cyrillic = Object.entries(enFlat)
      .filter(([key, text]) => !ownName.has(key) && /[Ѐ-ӿ]/.test(text))
      .map(([key]) => key);

    expect(cyrillic).toEqual([]);
  });

  it("have every Ukrainian plural form (one, few, many, other)", () => {
    const incomplete = [...pluralBases(ukFlat)]
      .filter(([, forms]) => !["one", "few", "many", "other"].every((form) => forms.has(form)))
      .map(([base]) => base);

    expect(incomplete).toEqual([]);
  });

  it("have every English plural form (one, other)", () => {
    const incomplete = [...pluralBases(enFlat)]
      .filter(([, forms]) => !["one", "other"].every((form) => forms.has(form)))
      .map(([base]) => base);

    expect(incomplete).toEqual([]);
  });

  it("use the same interpolation placeholders in both languages", () => {
    const different = Object.keys(enFlat)
      .filter((key) => key in ukFlat)
      .filter(
        (key) =>
          JSON.stringify(names(enFlat[key] ?? "")) !== JSON.stringify(names(ukFlat[key] ?? "")),
      )
      .filter((key) => !PLURAL.test(key));

    expect(different).toEqual([]);
  });
});
