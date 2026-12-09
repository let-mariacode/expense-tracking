import { describe, expect, it, vi } from "vitest";
import { ClassifierError, parseAnswer } from "./classifier.js";
import { createGeminiClassifier } from "./gemini.js";
import { categoryOfMcc, MCC_CATEGORIES } from "./mcc.js";
import { looksPersonal, merchantKey } from "./merchant.js";

const SLUGS = ["groceries", "restaurants"];

const request = {
  merchant: "aroma kava",
  mcc: null,
  direction: "expense" as const,
  categorySlugs: SLUGS,
};

describe("merchantKey", () => {
  it("drops card numbers, ids and trailing locations", () => {
    expect(merchantKey("SILPO  #1234 KYIV UA")).toBe("silpo");
    expect(merchantKey("Netflix.com 537541******1234")).toBe("netflix.com");
    expect(merchantKey("АТБ-Маркет №55")).toBe("атб-маркет");
  });

  it("keeps different merchants apart and is empty when none is named", () => {
    expect(merchantKey("Uber Eats")).not.toBe(merchantKey("Uber"));
    expect(merchantKey("12.05.2026 4411")).toBe("");
  });

  it("recognises money moved between people", () => {
    expect(looksPersonal(merchantKey("Від: Іван Петренко"))).toBe(true);
    expect(looksPersonal(merchantKey("Переказ на картку"))).toBe(true);
    expect(looksPersonal(merchantKey("Tokyo Sushi"))).toBe(false);
  });
});

describe("categoryOfMcc", () => {
  it("maps single codes and ranges", () => {
    expect(categoryOfMcc("5411")).toBe("groceries");
    expect(categoryOfMcc("3005")).toBe("travel");
    expect(categoryOfMcc("4829")).toBeUndefined();
    expect(categoryOfMcc(null)).toBeUndefined();
  });

  it("puts no code in two categories", () => {
    const codes = Object.values(MCC_CATEGORIES)
      .flat()
      .flatMap((range) =>
        typeof range === "number"
          ? [range]
          : Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i),
      );

    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("model answers", () => {
  it("rejects unknown categories and malformed output", () => {
    const answer = parseAnswer('{"category_slug":"hacked","merchant_name":" Aroma\\n"}', SLUGS);

    expect(answer).toEqual({ categorySlug: null, merchantName: "Aroma" });
    expect(() => parseAnswer("nonsense", SLUGS)).toThrow(ClassifierError);
    expect(() => parseAnswer('{"amount":1}', SLUGS)).toThrow(ClassifierError);
  });

  it("calls Gemini with the key in a header and only the minimal data", async () => {
    const text = '{"category_slug":"restaurants","merchant_name":"Aroma Kava"}';
    const send = vi.fn<typeof fetch>(async () =>
      Response.json({ candidates: [{ content: { parts: [{ text }] } }] }),
    );

    const gemini = createGeminiClassifier({ apiKey: "test-key", fetch: send });

    expect(await gemini.classify(request)).toEqual({
      categorySlug: "restaurants",
      merchantName: "Aroma Kava",
    });

    const [url, init] = send.mock.calls[0] ?? [];
    const body = JSON.parse(String(init?.body));

    expect(String(url)).not.toContain("test-key");
    expect(init?.headers).toMatchObject({ "x-goog-api-key": "test-key" });
    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual({
      merchant: "aroma kava",
      mcc: null,
      direction: "expense",
      allowed_category_slugs: SLUGS,
    });
  });

  it("reports an HTTP error as unavailable", async () => {
    const gemini = createGeminiClassifier({
      apiKey: "test-key",
      fetch: async () => new Response("{}", { status: 429 }),
    });

    await expect(gemini.classify(request)).rejects.toMatchObject({ code: "unavailable" });
  });
});
