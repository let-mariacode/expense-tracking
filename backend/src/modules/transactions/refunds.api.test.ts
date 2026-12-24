import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { transactionAuditLog, transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

interface Tx {
  id: string;
  settlement_amount: string;
  refund_of_transaction_id: string | null;
}

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;
let walletId: string;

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

  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");

  walletId = (
    await alice.post("/wallets", { name: "Card", type: "bank_card", currency: "UAH" })
  ).json<{ id: string }>().id;
});

async function add(amount: string, description = "x", client = alice, wallet = walletId) {
  const res = await client.post("/transactions/quick", {
    wallet_id: wallet,
    amount,
    description,
    occurred_at: "2026-12-01T10:00:00Z",
  });

  expect(res.statusCode).toBe(201);

  return res.json<Tx>();
}

const link = (client: TestClient, id: string, refundOf: string | null) =>
  client.patch(`/transactions/${id}`, { refund_of: refundOf });

describe("refund link", () => {
  it("links a refund to its purchase and removes the link, without touching the amounts", async () => {
    const purchase = await add("-100.00", "Shoes");
    const refund = await add("40.00", "Refund");

    const linked = await link(alice, refund.id, purchase.id);

    expect(linked.statusCode).toBe(200);
    expect(linked.json<Tx>().refund_of_transaction_id).toBe(purchase.id);
    expect(linked.json<Tx>().settlement_amount).toBe("40.00");

    const page = (await alice.get("/transactions")).json<{ transactions: Tx[] }>();

    expect(page.transactions.find((t) => t.id === purchase.id)?.settlement_amount).toBe("-100.00");

    const removed = await link(alice, refund.id, null);

    expect(removed.json<Tx>().refund_of_transaction_id).toBeNull();
  });

  it("works on an imported or bank transaction, whose amounts are otherwise fixed", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await db.update(transactions).set({ source: "monobank" }).where(eq(transactions.id, refund.id));

    expect((await link(alice, refund.id, purchase.id)).statusCode).toBe(200);
  });

  it("is income in analytics until it is linked, then it reduces the expenses", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    const summary = async () =>
      (
        await alice.get(
          "/analytics/summary?date_from=2026-12-01&date_to=2026-12-31&display_currency=UAH",
        )
      ).json<{ total_income: string; total_expenses: string; net: string }>();

    expect(await summary()).toMatchObject({ total_income: "40.00", total_expenses: "100.00" });

    await link(alice, refund.id, purchase.id);

    expect(await summary()).toMatchObject({
      total_income: "0.00",
      total_expenses: "60.00",
      net: "-60.00",
    });
  });

  it("audits the change", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await link(alice, refund.id, purchase.id);
    await link(alice, refund.id, purchase.id);

    const audit = await db
      .select()
      .from(transactionAuditLog)
      .where(eq(transactionAuditLog.transactionId, refund.id));

    expect(audit.filter((entry) => "refund_of" in entry.changes)).toHaveLength(1);
  });

  it("only lets money in refer to money out", async () => {
    const purchase = await add("-100.00");
    const other = await add("-5.00");
    const refund = await add("40.00");
    const income = await add("10.00");

    const notIncome = await link(alice, purchase.id, other.id);
    const notPurchase = await link(alice, refund.id, income.id);
    const self = await link(alice, refund.id, refund.id);

    expect(notIncome.statusCode).toBe(409);
    expect(notIncome.json<{ error: { code: string } }>().error.code).toBe("refund_must_be_income");
    expect(notPurchase.statusCode).toBe(409);

    expect(notPurchase.json<{ error: { code: string } }>().error.code).toBe(
      "refund_target_must_be_purchase",
    );

    expect(self.statusCode).toBe(400);
  });

  it("refuses another user's purchase and hides the refund from others", async () => {
    const bobWallet = (
      await bob.post("/wallets", { name: "B", type: "cash", currency: "UAH" })
    ).json<{ id: string }>().id;

    const bobsPurchase = await add("-100.00", "x", bob, bobWallet);
    const refund = await add("40.00");

    expect((await link(alice, refund.id, bobsPurchase.id)).statusCode).toBe(404);
    expect((await link(bob, refund.id, bobsPurchase.id)).statusCode).toBe(404);
  });

  it("drops the link when the purchase is deleted", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await link(alice, refund.id, purchase.id);
    await alice.delete(`/transactions/${purchase.id}`);

    const page = (await alice.get("/transactions")).json<{ transactions: Tx[] }>();

    expect(page.transactions.find((t) => t.id === refund.id)?.refund_of_transaction_id).toBeNull();
  });

  it("drops the link when the refund is no longer money in", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await link(alice, refund.id, purchase.id);

    const res = await alice.patch(`/transactions/${refund.id}`, { amount: "-40.00" });

    expect(res.json<Tx>().refund_of_transaction_id).toBeNull();
  });

  it("is removed when the refund becomes a transfer", async () => {
    const other = (
      await alice.post("/wallets", { name: "Other", type: "cash", currency: "UAH" })
    ).json<{ id: string }>().id;

    const purchase = await add("-100.00");
    const refund = await add("40.00");
    const out = await add("-40.00", "out", alice, other);

    await link(alice, refund.id, purchase.id);

    const res = await alice.put(`/transactions/${refund.id}/transfer`, {
      transfer_transaction_id: out.id,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json<{ transaction: Tx }>().transaction.refund_of_transaction_id).toBeNull();
  });
});

describe("refund limits", () => {
  const code = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;

  it("never lets the refunds of a purchase add up to more than it", async () => {
    const purchase = await add("-100.00");
    const first = await add("60.00");
    const second = await add("60.00");

    expect((await link(alice, first.id, purchase.id)).statusCode).toBe(200);

    const refused = await link(alice, second.id, purchase.id);

    expect(refused.statusCode).toBe(409);
    expect(code(refused)).toBe("refund_exceeds_purchase");

    await alice.patch(`/transactions/${second.id}`, { amount: "40.00" });

    expect((await link(alice, second.id, purchase.id)).statusCode).toBe(200);

    const raised = await alice.patch(`/transactions/${second.id}`, { amount: "41.00" });
    const lowered = await alice.patch(`/transactions/${purchase.id}`, { amount: "-99.99" });

    expect(code(raised)).toBe("refund_exceeds_purchase");
    expect(code(lowered)).toBe("refund_exceeds_purchase");
  });

  it("needs both sides to be settled in the same currency", async () => {
    const usd = (
      await alice.post("/wallets", { name: "Dollars", type: "cash", currency: "USD" })
    ).json<{ id: string }>().id;

    const purchase = await add("-100.00");
    const refund = await add("10.00", "Refund", alice, usd);

    const refused = await link(alice, refund.id, purchase.id);

    expect(refused.statusCode).toBe(409);
    expect(code(refused)).toBe("refund_currency_mismatch");
  });

  it("divides the refund of a split purchase between its parts", async () => {
    const categories = (await alice.get("/categories")).json<{
      categories: { id: string; kind: string }[];
    }>().categories;

    const [first, second, third] = categories.filter((c) => c.kind === "expense").map((c) => c.id);

    const purchase = await add("-100.00");

    const split = await alice.put(`/transactions/${purchase.id}/splits`, {
      splits: [
        { amount: "-33.33", category_id: first },
        { amount: "-33.33", category_id: second },
        { amount: "-33.34", category_id: third },
      ],
    });

    expect(split.statusCode).toBe(200);

    const refund = await add("10.00", "Refund");

    await link(alice, refund.id, purchase.id);

    const summary = (
      await alice.get(
        "/analytics/summary?date_from=2026-12-01&date_to=2026-12-31&display_currency=UAH",
      )
    ).json<{
      total_expenses: string;
      expense_categories: { category_id: string; total: string }[];
    }>();

    const totals = Object.fromEntries(
      summary.expense_categories.map((entry) => [entry.category_id, entry.total]),
    );

    expect(summary.total_expenses).toBe("90.00");
    expect(totals).toEqual({ [first!]: "30.00", [second!]: "30.00", [third!]: "30.00" });
  });
});

describe("deleting and restoring", () => {
  const linkOf = async (id: string) =>
    (await alice.get("/transactions"))
      .json<{ transactions: Tx[] }>()
      .transactions.find((row) => row.id === id)?.refund_of_transaction_id;

  const expenses = async () =>
    (
      await alice.get(
        "/analytics/summary?date_from=2026-12-01&date_to=2026-12-31&display_currency=UAH",
      )
    ).json<{ total_expenses: string }>().total_expenses;

  it("unlinks the refunds of a deleted purchase and links them again on restore", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await link(alice, refund.id, purchase.id);

    expect((await alice.delete(`/transactions/${purchase.id}`)).statusCode).toBe(204);
    expect(await linkOf(refund.id)).toBeNull();
    expect(await expenses()).toBe("0.00");

    const restored = await alice.post(`/transactions/${purchase.id}/restore`, {});

    expect(restored.statusCode).toBe(200);
    expect(await linkOf(refund.id)).toBe(purchase.id);
    expect(await expenses()).toBe("60.00");

    expect((await alice.post(`/transactions/${purchase.id}/restore`, {})).statusCode).toBe(200);
  });

  it("restores a refund without its link when the purchase is gone", async () => {
    const purchase = await add("-100.00");
    const refund = await add("40.00");

    await link(alice, refund.id, purchase.id);
    await alice.delete(`/transactions/${refund.id}`);
    await alice.delete(`/transactions/${purchase.id}`);

    const restored = await alice.post(`/transactions/${refund.id}/restore`, {});

    expect(restored.json()).toMatchObject({ transaction: { refund_of_transaction_id: null } });
  });

  it("restores both sides of a transfer, and drops the refunds of a row marked as one", async () => {
    const other = (
      await alice.post("/wallets", { name: "Cash", type: "cash", currency: "UAH" })
    ).json<{ id: string }>().id;

    const out = await add("-100.00");
    const refund = await add("40.00");
    const into = await add("100.00", "x", alice, other);

    await link(alice, refund.id, out.id);
    await alice.put(`/transactions/${out.id}/transfer`, { transfer_transaction_id: into.id });

    expect(await linkOf(refund.id)).toBeNull();

    await alice.delete(`/transactions/${into.id}`);

    const restored = await alice.post(`/transactions/${into.id}/restore`, {});

    expect(restored.json()).toMatchObject({
      transaction: { id: into.id, transfer_transaction_id: out.id },
      counterpart: { id: out.id, transfer_transaction_id: into.id },
    });
  });

  it("is only for the owner", async () => {
    const purchase = await add("-100.00");

    await alice.delete(`/transactions/${purchase.id}`);

    expect((await bob.post(`/transactions/${purchase.id}/restore`, {})).statusCode).toBe(404);
  });
});

describe("category and direction", () => {
  const categoryOf = async (kind: string) =>
    (await alice.get("/categories"))
      .json<{ categories: { id: string; kind: string }[] }>()
      .categories.find((category) => category.kind === kind)!.id;

  const code = (res: { json: () => unknown }) =>
    (res.json() as { error: { code: string } }).error.code;

  it("refuses a category of the other kind on create, update and split", async () => {
    const income = await categoryOf("income");
    const expense = await categoryOf("expense");

    const created = await alice.post("/transactions/quick", {
      wallet_id: walletId,
      amount: "-10.00",
      description: "x",
      category_id: income,
    });

    expect(created.statusCode).toBe(400);
    expect(code(created)).toBe("category_kind_mismatch");

    const spent = await add("-100.00");

    expect(code(await alice.patch(`/transactions/${spent.id}`, { category_id: income }))).toBe(
      "category_kind_mismatch",
    );

    const split = await alice.put(`/transactions/${spent.id}/splits`, {
      splits: [
        { amount: "-50.00", category_id: expense },
        { amount: "-50.00", category_id: income },
      ],
    });

    expect(code(split)).toBe("category_kind_mismatch");

    await alice.patch(`/transactions/${spent.id}`, { category_id: expense });

    const turned = await alice.patch(`/transactions/${spent.id}`, { amount: "100.00" });

    expect(code(turned)).toBe("category_kind_mismatch");
  });

  it("lets a linked refund take an expense category", async () => {
    const expense = await categoryOf("expense");

    const purchase = await add("-100.00");
    const refund = await add("40.00");

    expect(
      (await alice.patch(`/transactions/${refund.id}`, { category_id: expense })).statusCode,
    ).toBe(400);

    const linked = await alice.patch(`/transactions/${refund.id}`, {
      category_id: expense,
      refund_of: purchase.id,
    });

    expect(linked.statusCode).toBe(200);
  });
});
