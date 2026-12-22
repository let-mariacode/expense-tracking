import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

import {
  ClassifierError,
  type CategoryClassifier,
  type ClassificationRequest,
} from "./classifier.js";
import { runCategorization } from "./job.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let user: TestClient;
let walletId: string;
let categoryIds: Map<string, string>;

const silent = { warn() {} };

const asked: ClassificationRequest[] = [];

let outage = false;

const classifier: CategoryClassifier = {
  provider: "test",

  async classify(request) {
    if (outage) throw new ClassifierError("unavailable", "down");

    asked.push(request);

    return { categorySlug: "restaurants", merchantName: "Aroma Kava" };
  },
};

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
  app = await createTestApp(db);
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);
  asked.length = 0;
  outage = false;

  user = await registerClient(app, "categorize@example.test");

  // Suggestions are opt-in.
  await user.patch("/users/me", { ai_suggestions: true });

  const wallet = await user.post("/wallets", {
    name: "Card",
    type: "bank_card",
    currency: "UAH",
    initial_balance: "0",
  });

  walletId = wallet.json().id;

  const listed = (await user.get("/categories")).json();

  categoryIds = new Map(listed.categories.map((c: { id: string; slug: string }) => [c.slug, c.id]));
});

async function add(description: string, amount = "-100.00") {
  const response = await user.post("/transactions/quick", {
    wallet_id: walletId,
    amount,
    description,
  });

  expect(response.statusCode).toBe(201);

  return response.json();
}

async function find(id: string) {
  const listed = (await user.get("/transactions")).json();

  return listed.transactions.find((t: { id: string }) => t.id === id);
}

const choose = (id: string, slug: string) =>
  user.patch(`/transactions/${id}`, { category_id: categoryIds.get(slug) });

describe("automatic categorization", () => {
  it("sends the model what the MCC means, not only the code", async () => {
    const row = await add("Mystery Shop 12");

    await db.update(transactions).set({ mcc: "5732" }).where(eq(transactions.id, row.id));
    await runCategorization(db, classifier, silent);

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ mcc: "5732" });
    expect(asked[0]?.mccDescription).toMatch(/Miscellaneous Stores/);
  });

  it("asks the model once per merchant and marks the source", async () => {
    const first = await add("Aroma Kava #101");
    const second = await add("Aroma Kava #202");

    await runCategorization(db, classifier, silent);
    await runCategorization(db, classifier, silent);

    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ merchant: "aroma kava", direction: "expense" });

    for (const { id } of [first, second]) {
      expect(await find(id)).toMatchObject({
        category_id: categoryIds.get("restaurants"),
        category_source: "llm",
        merchant_name: "Aroma Kava",
      });
    }

    expect(await add("Aroma Kava")).toMatchObject({ category_source: "llm" });
  });

  it("never sends transfers between people", async () => {
    await add("Від: Іван Петренко", "500.00");
    await runCategorization(db, classifier, silent);

    expect(asked).toHaveLength(0);
  });

  it("leaves rows for the next run when the model is unreachable", async () => {
    const row = await add("Aroma Kava");

    outage = true;
    await runCategorization(db, classifier, silent);
    outage = false;
    await runCategorization(db, classifier, silent);

    expect(await find(row.id)).toMatchObject({ category_source: "llm" });
  });

  it("does not create a rule from a manual change", async () => {
    const row = await add("Silpo 12");

    await choose(row.id, "groceries");

    expect((await user.get("/merchant-rules")).json().rules).toEqual([]);
    expect(await add("Silpo")).toMatchObject({ category_id: null });
  });

  it("applies a requested rule, but not over manual choices", async () => {
    const chosen = await add("Silpo 1111");
    const manual = await add("Silpo 2222");
    const other = await add("Silpo 3333");
    const income = await add("Silpo 4444", "50.00");

    await choose(manual.id, "restaurants");
    await choose(chosen.id, "groceries");

    const created = await user.put(`/transactions/${chosen.id}/merchant-rule`, {});

    expect(created.json()).toMatchObject({ updated_count: 1 });
    expect(await find(other.id)).toMatchObject({ category_source: "merchant_rule" });
    expect(await find(manual.id)).toMatchObject({ category_source: "manual" });
    expect(await find(income.id)).toMatchObject({ category_id: null });
    expect(await add("Silpo")).toMatchObject({ category_id: categoryIds.get("groceries") });
  });

  it("stores a rule under the first word, so it covers the merchant's other spellings", async () => {
    const chosen = await add("Uber trip");
    const sibling = await add("Uber ride");
    const stranger = await add("Uberlin kiosk");

    await choose(chosen.id, "transport");

    const created = await user.put(`/transactions/${chosen.id}/merchant-rule`, {});

    expect(created.json()).toMatchObject({ rule: { merchant_key: "uber" }, updated_count: 1 });
    expect(await find(sibling.id)).toMatchObject({ category_source: "merchant_rule" });
    expect(await find(stranger.id)).toMatchObject({ category_id: null });
    expect(await add("Uber eats 12")).toMatchObject({ category_id: categoryIds.get("transport") });
  });

  it("creates a rule from a typed merchant name and applies it", async () => {
    const trip = await add("Uber trip");
    const manual = await add("Uber ride");

    await choose(manual.id, "restaurants");

    const created = await user.post("/merchant-rules", {
      merchant: "UBER trip 1234",
      category_id: categoryIds.get("transport"),
    });

    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ rule: { merchant_key: "uber" }, updated_count: 1 });
    expect(await find(trip.id)).toMatchObject({ category_source: "merchant_rule" });
    expect(await find(manual.id)).toMatchObject({ category_source: "manual" });
  });

  it("refuses a rule with no usable merchant text or another user's category", async () => {
    const empty = await user.post("/merchant-rules", {
      merchant: "1234 5678",
      category_id: categoryIds.get("transport"),
    });

    expect(empty.statusCode).toBe(400);

    const other = await registerClient(app, "other-rules@example.test");
    const own = await other.post("/categories", { name: "Mine", kind: "expense" });

    const stolen = await user.post("/merchant-rules", {
      merchant: "uber",
      category_id: own.json().id,
    });

    expect(stolen.statusCode).toBe(404);
  });

  it("reclassifies on request, dropping the manual choice", async () => {
    const row = await add("Aroma Kava");

    await choose(row.id, "groceries");

    const bulk = await user.post("/transactions/reclassify", {});

    expect(bulk.json()).toEqual({ updated_count: 0 });

    await user.post(`/transactions/${row.id}/reclassify`, {});
    await runCategorization(db, classifier, silent);

    expect(await find(row.id)).toMatchObject({ category_source: "llm" });
  });

  it("keeps users apart", async () => {
    const row = await add("Silpo");

    await choose(row.id, "groceries");

    const rule = (await user.put(`/transactions/${row.id}/merchant-rule`, {})).json().rule;
    const stranger = await registerClient(app, "stranger@example.test");

    expect((await stranger.get("/merchant-rules")).json().rules).toEqual([]);
    expect((await stranger.delete(`/merchant-rules/${rule.id}`)).statusCode).toBe(404);
    expect((await stranger.post(`/transactions/${row.id}/reclassify`, {})).statusCode).toBe(404);
    expect((await stranger.put(`/transactions/${row.id}/merchant-rule`, {})).statusCode).toBe(404);
  });
});

describe("a payee the model cannot place", () => {
  it('is not offered "Other", stays without a category and asks to be checked', async () => {
    const requests: ClassificationRequest[] = [];

    const unsure: CategoryClassifier = {
      provider: "test",
      async classify(request) {
        requests.push(request);

        return { categorySlug: null, merchantName: "qwrtz plkm" };
      },
    };

    const row = await add("QWRTZ PLKM");

    await runCategorization(db, unsure, silent);

    expect(requests[0]?.categorySlugs).not.toContain("other_expense");
    expect(await find(row.id)).toMatchObject({
      category_id: null,
      merchant_name: "QWRTZ PLKM",
      merchant_flag: "unclear",
    });
  });
});
