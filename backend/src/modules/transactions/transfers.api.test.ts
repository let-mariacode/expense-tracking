import { eq, inArray } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import { transactionAuditLog, transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;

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
});

interface Tx {
  id: string;
  wallet_id: string;
  transfer_transaction_id: string | null;
}

async function wallet(client: TestClient, name: string, currency = "UAH") {
  const res = await client.post("/wallets", { name, type: "bank_card", currency });

  return res.json<{ id: string }>().id;
}

async function add(client: TestClient, walletId: string, amount: string) {
  const res = await client.post("/transactions/quick", {
    wallet_id: walletId,
    amount,
    description: "test",
  });

  expect(res.statusCode).toBe(201);

  return res.json<Tx>().id;
}

/** Money out of one wallet and into another. */
async function pair() {
  const card = await wallet(alice, "Card");
  const cash = await wallet(alice, "Cash");

  return {
    card,
    cash,
    out: await add(alice, card, "-500"),
    into: await add(alice, cash, "500"),
  };
}

const link = (client: TestClient, id: string, other: string) =>
  client.put(`/transactions/${id}/transfer`, { transfer_transaction_id: other });

describe("PUT /transactions/:id/transfer", () => {
  it("links both sides to each other", async () => {
    const { out, into } = await pair();

    const res = await link(alice, out, into);

    expect(res.statusCode).toBe(200);

    expect(res.json()).toMatchObject({
      transaction: { id: out, transfer_transaction_id: into },
      counterpart: { id: into, transfer_transaction_id: out },
    });
  });

  it("accepts the sides in either order and amounts that differ", async () => {
    const card = await wallet(alice, "Card");
    const usd = await wallet(alice, "USD wallet", "USD");

    const out = await add(alice, card, "-1000");
    const into = await add(alice, usd, "24");

    expect((await link(alice, into, out)).statusCode).toBe(200);
  });

  it("is idempotent", async () => {
    const { out, into } = await pair();

    await link(alice, out, into);

    const again = await link(alice, out, into);

    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ transaction: { transfer_transaction_id: into } });
  });

  it("records the link in the audit log of both sides", async () => {
    const { out, into } = await pair();

    await link(alice, out, into);

    for (const [id, other] of [
      [out, into],
      [into, out],
    ] as const) {
      const entries = await db
        .select()
        .from(transactionAuditLog)
        .where(eq(transactionAuditLog.transactionId, id));

      expect(entries.at(-1)).toMatchObject({
        action: "update",
        changes: { transfer_transaction_id: { from: null, to: other } },
      });
    }
  });

  it("refuses a transaction as a transfer to itself", async () => {
    const { out } = await pair();

    const res = await link(alice, out, out);

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "transfer_same_transaction" } });
  });

  it("refuses two sides in the same wallet", async () => {
    const card = await wallet(alice, "Card");
    const out = await add(alice, card, "-100");
    const into = await add(alice, card, "100");

    const res = await link(alice, out, into);

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "transfer_same_wallet" } });
  });

  it("refuses two sides with the same direction", async () => {
    const card = await wallet(alice, "Card");
    const cash = await wallet(alice, "Cash");
    const first = await add(alice, card, "-100");
    const second = await add(alice, cash, "-100");

    const res = await link(alice, first, second);

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: "transfer_directions_must_differ" } });
  });

  it("refuses a transaction that is already part of a transfer", async () => {
    const { out, into, cash } = await pair();
    const other = await add(alice, cash, "500");

    await link(alice, out, into);

    const res = await link(alice, out, other);

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "transaction_already_transfer" } });

    expect((await link(alice, other, out)).statusCode).toBe(409);
  });

  it("does not reveal or link another user's transactions", async () => {
    const mine = await wallet(alice, "Card");
    const theirs = await wallet(bob, "Card");

    const out = await add(alice, mine, "-100");
    const bobs = await add(bob, theirs, "100");

    const res = await link(alice, out, bobs);

    expect(res.statusCode).toBe(404);

    const [row] = await db.select().from(transactions).where(eq(transactions.id, bobs));

    expect(row?.transferTransactionId).toBeNull();
  });

  it("answers 404 for an unknown transaction and 400 for a bad body", async () => {
    const { out } = await pair();

    expect((await link(alice, out, crypto.randomUUID())).statusCode).toBe(404);
    expect((await alice.put(`/transactions/${out}/transfer`, {})).statusCode).toBe(400);
  });

  it("requires authentication", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/v1/transactions/${crypto.randomUUID()}/transfer`,
      payload: { transfer_transaction_id: crypto.randomUUID() },
    });

    expect(res.statusCode).toBe(401);
  });
});

describe("DELETE /transactions/:id/transfer", () => {
  it("unlinks both sides, from either side", async () => {
    const { out, into } = await pair();

    await link(alice, out, into);

    const res = await alice.delete(`/transactions/${into}/transfer`);

    expect(res.statusCode).toBe(200);

    expect(res.json()).toMatchObject({
      transaction: { id: into, transfer_transaction_id: null },
      counterpart: { id: out, transfer_transaction_id: null },
    });

    // They can be linked again, to anything suitable.
    expect((await link(alice, out, into)).statusCode).toBe(200);
  });

  it("does nothing for a transaction that is not a transfer", async () => {
    const { out } = await pair();

    const res = await alice.delete(`/transactions/${out}/transfer`);

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ transaction: { id: out, transfer_transaction_id: null } });
  });

  it("answers 404 for another user's transaction", async () => {
    const { out } = await pair();

    expect((await bob.delete(`/transactions/${out}/transfer`)).statusCode).toBe(404);
  });
});

describe("transfers and other changes", () => {
  it("deleting one side deletes the other side too", async () => {
    const { out, into } = await pair();

    await link(alice, out, into);

    expect((await alice.delete(`/transactions/${out}`)).statusCode).toBe(204);

    const rows = await db
      .select()
      .from(transactions)
      .where(inArray(transactions.id, [out, into]));

    expect(rows).toEqual([]);
  });

  it("a hidden bank transaction does not stay linked", async () => {
    const { card, out, into } = await pair();

    // Imported rows cannot be created through the API yet.
    await db.update(transactions).set({ source: "import" }).where(eq(transactions.id, out));

    await link(alice, out, into);

    expect((await alice.delete(`/transactions/${out}`)).statusCode).toBe(204);

    const rows = await db.select().from(transactions).where(eq(transactions.walletId, card));

    expect(rows[0]?.deletedAt).not.toBeNull();
    expect(rows[0]?.transferTransactionId).toBeNull();

    // The other side went with it (a manual row is removed for good).
    const other = await db.select().from(transactions).where(eq(transactions.id, into));

    expect(other).toEqual([]);
  });

  it("refuses edits that would break the transfer, and allows the others", async () => {
    const { out, into, cash } = await pair();

    await link(alice, out, into);

    const direction = await alice.patch(`/transactions/${out}`, { amount: "500" });

    expect(direction.statusCode).toBe(409);
    expect(direction.json()).toMatchObject({ error: { code: "transfer_linked" } });

    const moved = await alice.patch(`/transactions/${out}`, { wallet_id: cash });

    expect(moved.statusCode).toBe(409);

    const amount = await alice.patch(`/transactions/${out}`, {
      amount: "-510",
      description: "fee",
    });

    expect(amount.statusCode).toBe(200);
    expect(amount.json()).toMatchObject({ transfer_transaction_id: into, amount: "-510.00" });
  });

  it("filters the list by transfer", async () => {
    const { out, into, card } = await pair();
    const plain = await add(alice, card, "-5");

    await link(alice, out, into);

    const ids = async (query: string) =>
      (await alice.get(`/transactions?${query}`))
        .json<{ transactions: Tx[] }>()
        .transactions.map((tx) => tx.id)
        .toSorted();

    expect(await ids("transfer=linked")).toEqual([out, into].toSorted());
    expect(await ids("transfer=unlinked")).toEqual([plain]);
    expect(await ids("")).toHaveLength(3);
  });

  it("the database rejects a transaction linked to itself and a counterpart used twice", async () => {
    const { out, into, cash } = await pair();
    const third = await add(alice, cash, "5");

    await expect(
      db.update(transactions).set({ transferTransactionId: out }).where(eq(transactions.id, out)),
    ).rejects.toMatchObject({ cause: { constraint: "transactions_transfer_not_self" } });

    await db
      .update(transactions)
      .set({ transferTransactionId: into })
      .where(eq(transactions.id, out));

    await expect(
      db
        .update(transactions)
        .set({ transferTransactionId: into })
        .where(eq(transactions.id, third)),
    ).rejects.toMatchObject({ cause: { constraint: "transactions_transfer_unique" } });
  });
});
