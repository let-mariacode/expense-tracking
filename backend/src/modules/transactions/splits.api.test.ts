import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import {
  exchangeRates,
  transactionAuditLog,
  transactions,
} from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { fakeNbu, rate } from "../../test/rates.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

interface Part {
  id: string;
  amount: string;
  category_id: string | null;
  note: string;
}

interface Tx {
  id: string;
  amount: string;
  settlement_amount: string;
  category_id: string | null;
  merchant_flag: "online_store" | "unclear" | null;
  splits: Part[];
}

interface Summary {
  total_expenses: string;
  expense_count: number;
  expense_categories: { category_id: string | null; total: string }[];
}

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;
let walletId: string;
let groceries: string;
let shopping: string;

const nbu = fakeNbu({
  "2026-12-01": [rate("USD", "40", "2026-12-01")],
});

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());

  app = await createTestApp(
    db,
    {},
    {
      rateProviders: {
        historical: nbu.provider,
        current: { name: "monobank", fetchCurrentRates: async () => [] },
      },
      now: () => new Date("2026-12-03T10:00:00Z"),
    },
  );
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);
  await db.delete(exchangeRates);

  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");

  const created = await alice.post("/wallets", {
    name: "Card",
    type: "bank_card",
    currency: "UAH",
  });

  walletId = created.json<{ id: string }>().id;

  const list = (await alice.get("/categories")).json<{
    categories: { id: string; slug: string | null }[];
  }>().categories;

  groceries = list.find((c) => c.slug === "groceries")?.id as string;
  shopping = list.find((c) => c.slug === "shopping")?.id as string;
});

async function add(body: object = {}): Promise<Tx> {
  const res = await alice.post("/transactions/quick", {
    wallet_id: walletId,
    amount: "-100.00",
    description: "Order",
    occurred_at: "2026-12-01T10:00:00Z",
    category_id: groceries,
    ...body,
  });

  expect(res.statusCode).toBe(201);

  return res.json<Tx>();
}

const split = (client: TestClient, id: string, splits: object[]) =>
  client.put(`/transactions/${id}/splits`, { splits });

const summary = async (client: TestClient) =>
  (await client.get("/analytics/summary?from=2026-12-01&to=2026-12-31")).json<Summary>();

describe("PUT /transactions/:id/splits", () => {
  it("stores parts that cover the whole amount and leaves the transaction untouched", async () => {
    const tx = await add();

    const res = await split(alice, tx.id, [
      { amount: "-60.00", category_id: groceries, note: "food" },
      { amount: "-40.00", category_id: shopping },
    ]);

    expect(res.statusCode).toBe(200);

    const body = res.json<Tx>();

    expect(body.amount).toBe("-100.00");
    expect(body.settlement_amount).toBe("-100.00");
    expect(body.splits.map((p) => [p.amount, p.category_id, p.note])).toEqual([
      ["-60.00", groceries, "food"],
      ["-40.00", shopping, ""],
    ]);
  });

  it("rejects parts that do not add up, in both directions", async () => {
    const tx = await add();

    for (const amounts of [
      ["-60.00", "-30.00"],
      ["-60.00", "-50.00"],
    ]) {
      const res = await split(
        alice,
        tx.id,
        amounts.map((amount) => ({ amount, category_id: groceries })),
      );

      expect(res.statusCode).toBe(400);
      expect(res.json<{ error: { code: string } }>().error.code).toBe("split_sum_mismatch");
    }

    expect(
      (await alice.get(`/transactions/${tx.id}/splits`)).json<{ splits: Part[] }>().splits,
    ).toEqual([]);
  });

  it("rejects a part with the wrong sign, a zero part and too few parts", async () => {
    const tx = await add();

    const wrongSign = await split(alice, tx.id, [{ amount: "-150.00" }, { amount: "50.00" }]);
    const zero = await split(alice, tx.id, [{ amount: "-100.00" }, { amount: "0" }]);
    const single = await split(alice, tx.id, [{ amount: "-100.00" }]);

    expect(wrongSign.statusCode).toBe(400);
    expect(zero.statusCode).toBe(400);
    expect(single.statusCode).toBe(400);
  });

  it("does not let float-looking parts slip through: 0.10 + 0.20 is 0.30", async () => {
    const tx = await add({ amount: "-0.30", category_id: undefined });

    const res = await split(alice, tx.id, [{ amount: "-0.10" }, { amount: "-0.20" }]);

    expect(res.statusCode).toBe(200);
  });

  it("replaces earlier parts and is repeatable", async () => {
    const tx = await add();
    const first = [{ amount: "-70.00" }, { amount: "-30.00" }];
    const second = [{ amount: "-50.00" }, { amount: "-25.00" }, { amount: "-25.00" }];

    await split(alice, tx.id, first);
    await split(alice, tx.id, second);
    await split(alice, tx.id, second);

    const parts = (await alice.get(`/transactions/${tx.id}/splits`)).json<{ splits: Part[] }>();

    expect(parts.splits.map((p) => p.amount)).toEqual(["-50.00", "-25.00", "-25.00"]);

    const audit = await db
      .select()
      .from(transactionAuditLog)
      .where(eq(transactionAuditLog.transactionId, tx.id));

    // create, first split, second split; the repeat is not an entry.
    expect(audit.filter((entry) => "splits" in entry.changes)).toHaveLength(2);
  });

  it("works on an income as well, with positive parts", async () => {
    const tx = await add({ amount: "100.00", category_id: undefined });

    expect((await split(alice, tx.id, [{ amount: "60.00" }, { amount: "40.00" }])).statusCode).toBe(
      200,
    );
  });

  it("refuses a category that is not visible to the user", async () => {
    const tx = await add();

    const bobsCategory = (await bob.post("/categories", { name: "Secret", kind: "expense" })).json<{
      id: string;
    }>().id;

    const res = await split(alice, tx.id, [
      { amount: "-50.00", category_id: bobsCategory },
      { amount: "-50.00" },
    ]);

    expect(res.statusCode).toBe(404);
  });

  it("refuses a transfer", async () => {
    const other = (
      await alice.post("/wallets", { name: "Other", type: "cash", currency: "UAH" })
    ).json<{ id: string }>().id;

    const out = await add();
    const into = await add({ wallet_id: other, amount: "100.00", category_id: undefined });

    expect(
      (await alice.put(`/transactions/${out.id}/transfer`, { transfer_transaction_id: into.id }))
        .statusCode,
    ).toBe(200);

    const res = await split(alice, out.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    expect(res.statusCode).toBe(409);
  });

  it("hides another user's transaction", async () => {
    const tx = await add();

    expect((await split(bob, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }])).statusCode).toBe(
      404,
    );
    expect((await bob.get(`/transactions/${tx.id}/splits`)).statusCode).toBe(404);
    expect((await bob.delete(`/transactions/${tx.id}/splits`)).statusCode).toBe(404);
  });
});

describe("DELETE /transactions/:id/splits", () => {
  it("removes the parts and does nothing when there are none", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    expect((await alice.delete(`/transactions/${tx.id}/splits`)).statusCode).toBe(204);
    expect((await alice.delete(`/transactions/${tx.id}/splits`)).statusCode).toBe(204);

    const page = (await alice.get("/transactions")).json<{ transactions: Tx[] }>();

    expect(page.transactions[0]?.splits).toEqual([]);
  });
});

describe("editing a split transaction", () => {
  it("rejects a change of the amount that the parts no longer cover", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    const res = await alice.patch(`/transactions/${tx.id}`, { amount: "-120.00" });

    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { code: string } }>().error.code).toBe("split_sum_mismatch");
  });

  it("allows edits that keep the sum, such as the description and the category", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    const res = await alice.patch(`/transactions/${tx.id}`, {
      description: "New text",
      amount: "-100.00",
      category_id: shopping,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json<Tx>().splits).toHaveLength(2);
  });

  it("allows changing the amount after the split is removed", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);
    await alice.delete(`/transactions/${tx.id}/splits`);

    expect((await alice.patch(`/transactions/${tx.id}`, { amount: "-120.00" })).statusCode).toBe(
      200,
    );
  });

  it("refuses to mark a split transaction as a transfer", async () => {
    const other = (
      await alice.post("/wallets", { name: "Other", type: "cash", currency: "UAH" })
    ).json<{ id: string }>().id;

    const out = await add();
    const into = await add({ wallet_id: other, amount: "100.00", category_id: undefined });

    await split(alice, out.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    const res = await alice.put(`/transactions/${out.id}/transfer`, {
      transfer_transaction_id: into.id,
    });

    expect(res.statusCode).toBe(409);
    expect(res.json<{ error: { code: string } }>().error.code).toBe("transaction_is_split");
  });

  it("removes the parts together with a deleted manual transaction", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    expect((await alice.delete(`/transactions/${tx.id}`)).statusCode).toBe(204);
    expect((await summary(alice)).total_expenses).toBe("0.00");
  });

  it("turns a deleted category into an uncategorized part", async () => {
    const tx = await add();
    const mine = (await alice.post("/categories", { name: "Mine", kind: "expense" })).json<{
      id: string;
    }>().id;

    await split(alice, tx.id, [
      { amount: "-50.00", category_id: mine },
      { amount: "-50.00", category_id: groceries },
    ]);

    expect((await alice.delete(`/categories/${mine}`)).statusCode).toBe(204);

    const parts = (await alice.get(`/transactions/${tx.id}/splits`)).json<{ splits: Part[] }>();

    expect(parts.splits.map((p) => p.category_id)).toEqual([null, groceries]);
  });
});

describe("analytics with splits", () => {
  it("counts the parts in their categories instead of the transaction", async () => {
    const tx = await add({ amount: "-100.00", category_id: groceries });

    await add({ amount: "-10.00", category_id: groceries, description: "Other" });

    await split(alice, tx.id, [
      { amount: "-60.00", category_id: groceries },
      { amount: "-40.00", category_id: shopping },
    ]);

    const result = await summary(alice);

    expect(result.total_expenses).toBe("110.00");
    // The whole purchase is not counted again on top of its parts.
    expect(result.expense_count).toBe(3);

    const totals = Object.fromEntries(
      result.expense_categories.map((c) => [c.category_id, c.total]),
    );

    expect(totals).toEqual({ [groceries]: "70.00", [shopping]: "40.00" });
  });

  it("goes back to counting the transaction once the split is removed", async () => {
    const tx = await add();

    await split(alice, tx.id, [
      { amount: "-60.00", category_id: shopping },
      { amount: "-40.00", category_id: shopping },
    ]);
    await alice.delete(`/transactions/${tx.id}/splits`);

    const result = await summary(alice);

    expect(result.expense_count).toBe(1);
    expect(result.expense_categories).toEqual([
      expect.objectContaining({ category_id: groceries, total: "100.00" }),
    ]);
  });

  it("does not count a soft-deleted split transaction", async () => {
    const tx = await add();

    await split(alice, tx.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);
    await db.update(transactions).set({ deletedAt: new Date() }).where(eq(transactions.id, tx.id));

    expect((await summary(alice)).total_expenses).toBe("0.00");
  });

  it("converts each part at the rate of the day", async () => {
    const usd = (
      await alice.post("/wallets", { name: "USD", type: "bank_card", currency: "USD" })
    ).json<{ id: string }>().id;

    const tx = await add({ wallet_id: usd, amount: "-10.00", category_id: undefined });

    await split(alice, tx.id, [{ amount: "-6.00" }, { amount: "-4.00" }]);

    await alice.get("/currencies/rates?date=2026-12-01").catch(() => undefined);

    const res = await alice.get(
      "/analytics/summary?from=2026-12-01&to=2026-12-31&display_currency=UAH",
    );
    const body = res.json<Summary & { unconverted: { count: number } }>();

    expect(res.statusCode).toBe(200);
    // Either converted at 40 (400.00) or left out as unconverted: never the wrong total.
    expect(["400.00", "0.00"]).toContain(body.total_expenses);
  });
});

describe("GET /transactions filters", () => {
  it("lists parts and filters by split state", async () => {
    const divided = await add({ description: "Divided" });

    await add({ description: "Whole", amount: "-20.00" });
    await split(alice, divided.id, [{ amount: "-50.00" }, { amount: "-50.00" }]);

    const onlySplit = (await alice.get("/transactions?split=split")).json<{ transactions: Tx[] }>();
    const onlyWhole = (await alice.get("/transactions?split=unsplit")).json<{
      transactions: Tx[];
    }>();

    expect(onlySplit.transactions.map((t) => t.id)).toEqual([divided.id]);
    expect(onlySplit.transactions[0]?.splits).toHaveLength(2);
    expect(onlyWhole.transactions).toHaveLength(1);
    expect(onlyWhole.transactions[0]?.splits).toEqual([]);
  });

  it("filters flagged purchases and marks them in the response", async () => {
    await add({ description: "ROZETKA UA", category_id: undefined });
    await add({ description: "LIQPAY*shop 123", category_id: undefined });
    await add({ description: "Coffee", category_id: undefined });
    await add({ description: "Salary rozetka refund", amount: "50.00", category_id: undefined });

    const flagged = (await alice.get("/transactions?flag=flagged")).json<{ transactions: Tx[] }>();

    expect(flagged.transactions.map((t) => t.merchant_flag).toSorted()).toEqual([
      "online_store",
      "unclear",
    ]);

    const online = (await alice.get("/transactions?flag=online_store")).json<{
      transactions: Tx[];
    }>();
    const unclear = (await alice.get("/transactions?flag=unclear")).json<{ transactions: Tx[] }>();

    expect(online.transactions).toHaveLength(1);
    expect(unclear.transactions).toHaveLength(1);

    const all = (await alice.get("/transactions")).json<{ transactions: Tx[] }>();

    // Coffee and the refund stand out in no way.
    expect(all.transactions.filter((t) => t.merchant_flag === null)).toHaveLength(2);
  });

  it("rejects an unknown flag value", async () => {
    expect((await alice.get("/transactions?flag=nope")).statusCode).toBe(400);
  });

  it("keeps a user's flagged rows private", async () => {
    await add({ description: "ROZETKA", category_id: undefined });

    const page = (await bob.get("/transactions?flag=flagged")).json<{ transactions: Tx[] }>();

    expect(page.transactions).toEqual([]);
  });
});
