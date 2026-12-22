import { describe, expect, it, vi } from "vitest";

import { ClassifierError, parseAnswer } from "./classifier.js";
import { createGeminiClassifier } from "./gemini.js";
import { categoryOfMcc, MCC_CATEGORIES } from "./mcc.js";
import { looksPersonal, merchantKey, ruleKey } from "./merchant.js";

const SLUGS = ["groceries", "restaurants"];

const request = {
  merchant: "aroma kava",
  mcc: null,
  direction: "expense" as const,
  categorySlugs: SLUGS,
};

describe("ruleKey", () => {
  it("takes the first word of a merchant key", () => {
    expect(ruleKey("uber trip")).toBe("uber");
    expect(ruleKey("silpo")).toBe("silpo");
  });

  it("keeps the whole key when it starts with a very short word", () => {
    expect(ruleKey("ip romashka")).toBe("ip romashka");
  });
});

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

  it.each([
    "P24 *Kovtun Iryna",
    "Яна К.",
    "ФОП Проскурня Тетяна Михайлівна",
    "Кашапов Василь Альбертович",
    "на білу картку",
    "з гривневого рахунку ФОП",
  ])("keeps %s away from the LLM", (description) => {
    expect(looksPersonal(merchantKey(description))).toBe(true);
  });

  it("keeps a bare name away only when the bank marks it as a transfer", () => {
    expect(looksPersonal("настя", "4829")).toBe(true);
    expect(looksPersonal("настя")).toBe(false);
  });

  it.each(["netflix.com", "нова пошта", "wog азс", "аптека доброго дня", "coffee house"])(
    "still asks about %s",
    (description) => {
      expect(looksPersonal(merchantKey(description), "5411")).toBe(false);
    },
  );

  it.each([
    "Петренко Олена",
    "Olena Petrenko",
    "Ivan Kovalchuk",
    "Марічка Бондар",
    "Шевченко Т",
    "Nakonechnyi Stepan",
  ])("keeps the name %s away without an MCC", (description) => {
    expect(looksPersonal(merchantKey(description))).toBe(true);
  });

  it.each([
    "Сільпо",
    "АТБ-Маркет",
    "Нова Пошта",
    "Aroma Kava",
    "Tokyo Sushi",
    "Anna Pizza",
    "Netflix.com",
    "WOG АЗС",
    "Аптека доброго дня",
    "Coffee House",
    "Rozetka",
    "Uber Eats",
  ])("still asks about the shop %s without an MCC", (description) => {
    expect(looksPersonal(merchantKey(description))).toBe(false);
  });

  it("asks about a shop with a name in it when the bank gives its MCC", () => {
    expect(looksPersonal(merchantKey("Olena Petrenko"), "5977")).toBe(false);
  });
});

describe("categoryOfMcc", () => {
  it("maps single codes and ranges", () => {
    expect(categoryOfMcc("5411")).toBe("groceries");
    expect(categoryOfMcc("3005")).toBe("travel");
    expect(categoryOfMcc("4829")).toBeUndefined();
    expect(categoryOfMcc(null)).toBeUndefined();
  });

  it("falls back to the group of the MCC dataset for codes the table does not list", () => {
    expect(categoryOfMcc("3301")).toBe("travel");
    expect(categoryOfMcc("5561")).toBe("transport");
    expect(categoryOfMcc("7833")).toBe("entertainment");
    expect(categoryOfMcc("7801")).toBe("entertainment");
  });

  it("lets the table win over the group, and never uses mixed groups", () => {
    expect(categoryOfMcc("7512")).toBe("travel");
    expect(categoryOfMcc("4411")).toBe("travel");

    expect(categoryOfMcc("5299")).toBeUndefined();
    expect(categoryOfMcc("6022")).toBeUndefined();
    expect(categoryOfMcc("7389")).toBeUndefined();
  });

  it("never categorizes transfers, catch-alls or the dataset's misfiled securities code", () => {
    for (const code of [
      "4829",
      "6010",
      "6011",
      "6051",
      "6236",
      "6538",
      "5999",
      "7299",
      "7399",
      "8999",
    ]) {
      expect(categoryOfMcc(code)).toBeUndefined();
    }
  });

  it("maps the codes added to the table in the review of 2026-12-15", () => {
    expect(categoryOfMcc("4815")).toBe("communication");
    expect(categoryOfMcc("7511")).toBe("transport");
    expect(categoryOfMcc("7524")).toBe("transport");
    expect(categoryOfMcc("7280")).toBe("health");
    expect(categoryOfMcc("8044")).toBe("health");
    expect(categoryOfMcc("7211")).toBe("personal_care");
    expect(categoryOfMcc("5964")).toBe("shopping");
    expect(categoryOfMcc("9411")).toBe("fees_taxes");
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

  it("tells Gemini what the MCC means, and says nothing extra without one", async () => {
    const text = '{"category_slug":"shopping","merchant_name":null}';

    const send = vi.fn<typeof fetch>(async () =>
      Response.json({ candidates: [{ content: { parts: [{ text }] } }] }),
    );

    const gemini = createGeminiClassifier({ apiKey: "test-key", fetch: send });

    await gemini.classify({
      ...request,
      mcc: "5732",
      mccDescription: "Household appliance, Miscellaneous Stores",
    });

    const [, init] = send.mock.calls[0] ?? [];

    const body = JSON.parse(String(init?.body));

    expect(JSON.parse(body.contents[0].parts[0].text)).toEqual({
      merchant: "aroma kava",
      mcc: "5732",
      mcc_description: "Household appliance, Miscellaneous Stores",
      direction: "expense",
      allowed_category_slugs: SLUGS,
    });

    expect(body.systemInstruction.parts[0].text).toContain("mcc_description");
  });

  it("reports an HTTP error as unavailable", async () => {
    const gemini = createGeminiClassifier({
      apiKey: "test-key",
      fetch: async () => new Response("{}", { status: 429 }),
    });

    await expect(gemini.classify(request)).rejects.toMatchObject({ code: "unavailable" });
  });
});
