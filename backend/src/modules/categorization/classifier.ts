import { z } from "zod";

import type { CategoryKind } from "./apply.js";

export interface ClassificationRequest {
  merchant: string;
  mcc: string | null;
  mccDescription?: string | null | undefined;
  direction: CategoryKind;
  categorySlugs: string[];
}

export interface Classification {
  categorySlug: string | null;
  merchantName: string | null;
}

export interface CategoryClassifier {
  readonly provider: string;
  classify(request: ClassificationRequest): Promise<Classification>;
}

export class ClassifierError extends Error {
  constructor(
    readonly code: "unavailable" | "invalid_response",
    message: string,
  ) {
    super(message);

    this.name = "ClassifierError";
  }
}

const answerSchema = z.object({
  category_slug: z.string().nullable(),
  merchant_name: z.string().nullable(),
});

export function parseAnswer(text: string, categorySlugs: string[]): Classification {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    throw new ClassifierError("invalid_response", "The answer is not JSON");
  }

  const parsed = answerSchema.safeParse(json);

  if (!parsed.success) {
    throw new ClassifierError("invalid_response", "The answer has the wrong shape");
  }

  const { category_slug: slug, merchant_name: name } = parsed.data;

  const cleanName = name
    ?.replace(/[\p{Cc}\s]+/gu, " ")
    .trim()
    .slice(0, 100);

  return {
    categorySlug: slug && categorySlugs.includes(slug) ? slug : null,
    merchantName: cleanName || null,
  };
}

const FAKE_WORDS: [RegExp, string][] = [
  [/coffee|кава|cafe|кафе|pizza/u, "restaurants"],
  [/market|маркет|сільпо|атб/u, "groceries"],
  [/taxi|uber|bolt|uklon/u, "transport"],
  [/netflix|spotify|youtube/u, "subscriptions"],
  [/salary|зарплат/u, "salary"],
];

export function createFakeClassifier(): CategoryClassifier {
  return {
    provider: "fake",

    async classify({ merchant, categorySlugs }) {
      const slug = FAKE_WORDS.find(([word]) => word.test(merchant))?.[1];

      return {
        categorySlug: slug && categorySlugs.includes(slug) ? slug : null,
        merchantName: merchant,
      };
    },
  };
}
