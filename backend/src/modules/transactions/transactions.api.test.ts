import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import {
  transactionAuditLog,
  transactions,
  users,
} from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

interface Wallet {
  id: string;
  balance: string;
  initial_balance: string;
  archived: boolean;
}

interface Tx {
  id: string;
  wallet_id: string;
  amount: string;
  currency: string;
  settlement_amount: string;
  settlement_currency: string;
  description: string;
  category_id: string | null;
  category_source: string | null;
  occurred_at: string;
}

interface Category {
  id: string;
  kind: string;
  is_system: boolean;
  slug: string | null;
  name: string | null;
}

interface Page {
  transactions: Tx[];
  next_cursor: string | null;
}

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;

beforeAll(async () => {
  const database = await createTestDatabase();

  db = database.db;
  closeDb = database.close;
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

async function createWallet(client: TestClient, body: object = {}): Promise<Wallet> {
  const res = await client.post("/wallets", {
    name: "Card",
    type: "bank_card",
    currency: "UAH",
    ...body,
  });

  expect(res.statusCode).toBe(201);

  return res.json<Wallet>();
}

async function addTx(client: TestClient, body: object): Promise<Tx> {
  const res = await client.post("/transactions/quick", body);

  expect(res.statusCode).toBe(201);

  return res.json<Tx>();
}

async function listTx(client: TestClient, query = ""): Promise<Page> {
  const res = await client.get(`/transactions${query}`);

  expect(res.statusCode).toBe(200);

  return res.json<Page>();
}

async function listWallets(client: TestClient, query = ""): Promise<Wallet[]> {
  return (await client.get(`/wallets${query}`)).json<{ wallets: Wallet[] }>().wallets;
}

async function listCategories(client: TestClient): Promise<Category[]> {
  return (await client.get("/categories")).json<{ categories: Category[] }>().categories;
}

async function createCategory(client: TestClient, name: string): Promise<Category> {
  const res = await client.post("/categories", { name, kind: "expense" });

  expect(res.statusCode).toBe(201);

  return res.json<Category>();
}

async function systemCategory(slug: string): Promise<string> {
  const found = (await listCategories(alice)).find((c) => c.slug === slug);

  if (!found) throw new Error(`No system category ${slug}`);

  return found.id;
}

async function insertBankTx(walletId: string): Promise<string> {
  const [row] = await db
    .insert(transactions)
    .values({
      userId: alice.userId,
      walletId,
      source: "monobank",
      occurredAt: new Date("2026-11-01T10:00:00.000Z"),
      amount: "-100.00",
      currency: "UAH",
      settlementAmount: "-100.00",
      settlementCurrency: "UAH",
      description: "SILPO 42",
      normalizedDescription: "silpo 42",
      providerTransactionId: "mono-1",
    })
    .returning({ id: transactions.id });

  if (!row) throw new Error("No row");

  return row.id;
}

describe("authentication", () => {
  it.each(["/wallets", "/categories", "/transactions"])("protects %s", async (url) => {
    const res = await app.inject({ method: "GET", url: `/api/v1${url}` });

    expect(res.statusCode).toBe(401);
  });
});

describe("wallets", () => {
  it("creates a wallet and derives its balance from the transactions", async () => {
    const wallet = await createWallet(alice, { initial_balance: "100.1" });

    expect(wallet).toMatchObject({ initial_balance: "100.10", balance: "100.10" });

    await addTx(alice, { wallet_id: wallet.id, amount: "-0.20" });
    await addTx(alice, { wallet_id: wallet.id, amount: "0.40" });

    expect((await listWallets(alice))[0]?.balance).toBe("100.30");
  });

  it("formats a zero-decimal currency without decimals", async () => {
    const wallet = await createWallet(alice, { currency: "JPY", initial_balance: "1200" });

    expect(wallet.balance).toBe("1200");
  });

  it.each([
    [{ name: "  " }],
    [{ type: "crypto" }],
    [{ currency: "KWD" }],
    [{ initial_balance: "1.005" }],
    [{ initial_balance: 5 }],
    [{ currency: "JPY", initial_balance: "1.5" }],
    [{ user_id: "someone" }],
  ])("rejects %o", async (override) => {
    const res = await alice.post("/wallets", {
      name: "Card",
      type: "cash",
      currency: "UAH",
      ...override,
    });

    expect(res.statusCode).toBe(400);
  });

  it("archives and restores; an archived wallet takes no new transactions", async () => {
    const wallet = await createWallet(alice);

    await alice.patch(`/wallets/${wallet.id}`, { archived: true });

    expect(await listWallets(alice)).toHaveLength(0);
    expect(await listWallets(alice, "?include_archived=true")).toHaveLength(1);

    const res = await alice.post("/transactions/quick", { wallet_id: wallet.id, amount: "-1" });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: "wallet_archived" } });

    await alice.patch(`/wallets/${wallet.id}`, { archived: false });

    await addTx(alice, { wallet_id: wallet.id, amount: "-1" });
  });

  it("does not let the currency change", async () => {
    const wallet = await createWallet(alice);

    const res = await alice.patch(`/wallets/${wallet.id}`, { currency: "USD" });

    expect(res.statusCode).toBe(400);
  });
});

describe("ownership", () => {
  it("hides another user's wallets, transactions and categories", async () => {
    const wallet = await createWallet(alice);
    const tx = await addTx(alice, { wallet_id: wallet.id, amount: "-5" });
    const category = await createCategory(alice, "Pets");
    const bobWallet = await createWallet(bob);
    const bobTx = await addTx(bob, { wallet_id: bobWallet.id, amount: "-1" });

    expect(await listWallets(bob)).toHaveLength(1);
    expect((await listTx(bob)).transactions.map((t) => t.id)).toEqual([bobTx.id]);
    expect((await listTx(bob, `?wallet_id=${wallet.id}`)).transactions).toEqual([]);
    expect((await listCategories(bob)).some((c) => c.id === category.id)).toBe(false);

    const attempts = [
      await bob.patch(`/wallets/${wallet.id}`, { name: "Mine" }),
      await bob.post("/transactions/quick", { wallet_id: wallet.id, amount: "-1" }),
      await bob.patch(`/transactions/${tx.id}`, { description: "x" }),
      await bob.delete(`/transactions/${tx.id}`),
      await bob.patch(`/transactions/${bobTx.id}`, { wallet_id: wallet.id }),
      await bob.patch(`/transactions/${bobTx.id}`, { category_id: category.id }),
      await bob.post("/transactions/quick", {
        wallet_id: bobWallet.id,
        amount: "-1",
        category_id: category.id,
      }),
      await bob.patch(`/categories/${category.id}`, { name: "Mine" }),
      await bob.delete(`/categories/${category.id}`),
    ];

    expect(attempts.map((res) => res.statusCode)).toEqual(attempts.map(() => 404));
    expect((await listTx(alice)).transactions).toEqual([tx]);
  });

  it("is also enforced by the database: no transaction in another user's wallet", async () => {
    const wallet = await createWallet(alice);

    await expect(
      db.insert(transactions).values({
        userId: bob.userId,
        walletId: wallet.id,
        source: "manual",
        occurredAt: new Date(),
        amount: "-1",
        currency: "UAH",
        settlementAmount: "-1",
        settlementCurrency: "UAH",
      }),
    ).rejects.toThrow(/Failed query/);
  });

  it("removes everything a deleted user owns and keeps the system categories", async () => {
    const wallet = await createWallet(alice);
    const category = await createCategory(alice, "Pets");

    await addTx(alice, { wallet_id: wallet.id, amount: "-5", category_id: category.id });

    await db.delete(users).where(eq(users.id, alice.userId));

    expect(await db.select().from(transactions)).toEqual([]);
    expect(await listCategories(bob)).toHaveLength(22);
  });
});

describe("categories", () => {
  it("lists the seeded system categories", async () => {
    const categories = await listCategories(alice);

    expect(categories).toHaveLength(22);
    expect(categories.filter((c) => c.kind === "income")).toHaveLength(5);
    expect(categories.every((c) => c.is_system && c.slug && c.name === null)).toBe(true);
  });

  it("creates and renames own categories, unique per kind ignoring case", async () => {
    const created = await createCategory(alice, " Коти ");

    expect(created).toMatchObject({ name: "Коти", is_system: false, slug: null });

    const duplicate = await alice.post("/categories", { name: "КОТИ", kind: "expense" });

    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ error: { code: "category_exists" } });

    for (const name of ["Groceries", " продукти "]) {
      const builtIn = await alice.post("/categories", { name, kind: "expense" });

      expect(builtIn.statusCode).toBe(409);
    }

    const own = await alice.post("/categories", { name: "Дача", kind: "expense" });

    const taken = await alice.patch(`/categories/${own.json().id}`, { name: "Transport" });

    expect(taken.statusCode).toBe(409);

    const otherKind = await alice.post("/categories", { name: "Коти", kind: "income" });

    expect(otherKind.statusCode).toBe(201);
    await createCategory(bob, "Коти");

    const renamed = await alice.patch(`/categories/${created.id}`, { name: "Пси" });

    expect(renamed.json()).toMatchObject({ name: "Пси" });
  });

  it("does not let system categories change", async () => {
    const id = await systemCategory("groceries");

    expect((await alice.patch(`/categories/${id}`, { name: "x" })).statusCode).toBe(403);
    expect((await alice.delete(`/categories/${id}`)).statusCode).toBe(403);
  });

  it("uncategorizes transactions when a category is deleted, and audits it", async () => {
    const wallet = await createWallet(alice);
    const category = await createCategory(alice, "Pets");

    const tx = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-5",
      category_id: category.id,
    });

    expect((await alice.delete(`/categories/${category.id}`)).statusCode).toBe(204);

    expect((await listTx(alice)).transactions[0]).toMatchObject({
      category_id: null,
      category_source: null,
    });

    const audit = await db
      .select()
      .from(transactionAuditLog)
      .where(eq(transactionAuditLog.transactionId, tx.id));

    expect(audit.find((a) => a.action === "update")?.changes).toEqual({
      category_id: { from: category.id, to: null },
    });
  });
});

describe("quick add", () => {
  it("stores the wallet currency, description and chosen category", async () => {
    const wallet = await createWallet(alice);
    const groceries = await systemCategory("groceries");

    const tx = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-250.5",
      description: "  Сільпо   №5 ",
      category_id: groceries,
      occurred_at: "2026-11-30T14:00:00+02:00",
    });

    expect(tx).toMatchObject({
      amount: "-250.50",
      currency: "UAH",
      settlement_amount: "-250.50",
      settlement_currency: "UAH",
      description: "  Сільпо   №5 ",
      category_id: groceries,
      category_source: "manual",
      occurred_at: "2026-11-30T12:00:00.000Z",
    });

    const found = await listTx(alice, `?search=${encodeURIComponent("СІЛЬПО №5")}`);

    expect(found.transactions).toEqual([tx]);
  });

  it("keeps the original currency next to what the wallet was charged", async () => {
    const wallet = await createWallet(alice, { initial_balance: "1000" });

    const tx = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-10",
      currency: "USD",
      settlement_amount: "-415.25",
    });

    expect(tx).toMatchObject({
      amount: "-10.00",
      currency: "USD",
      settlement_amount: "-415.25",
      settlement_currency: "UAH",
    });

    expect((await listWallets(alice))[0]?.balance).toBe("584.75");
  });

  it.each([
    [{ amount: "0" }],
    [{ amount: -5 }],
    [{ amount: "-1.001" }],
    [{ amount: "-1", currency: "USD" }],
    [{ amount: "-1", occurred_at: "2026-11-30" }],
    [{ amount: "-1", description: "x".repeat(501) }],
  ])("rejects %o", async (body) => {
    const wallet = await createWallet(alice);

    const res = await alice.post("/transactions/quick", { wallet_id: wallet.id, ...body });

    expect(res.statusCode).toBe(400);
    expect((await listTx(alice)).transactions).toEqual([]);
  });
});

describe("list", () => {
  it("pages newest first without skipping rows that share a timestamp", async () => {
    const wallet = await createWallet(alice);

    for (let i = 1; i <= 5; i += 1) {
      await addTx(alice, {
        wallet_id: wallet.id,
        amount: `-${i}`,
        occurred_at: "2026-11-20T10:00:00.000Z",
      });
    }

    const newest = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-6",
      occurred_at: "2026-11-21T10:00:00.000Z",
    });

    const seen: string[] = [];

    let cursor: string | null = null;

    do {
      const page: Page = await listTx(alice, `?limit=2${cursor ? `&cursor=${cursor}` : ""}`);

      seen.push(...page.transactions.map((t) => t.id));
      cursor = page.next_cursor;
    } while (cursor);

    expect(seen).toHaveLength(6);
    expect(new Set(seen).size).toBe(6);
    expect(seen[0]).toBe(newest.id);
  });

  it("filters by type, category, wallet, date range and literal search text", async () => {
    const wallet = await createWallet(alice);
    const cash = await createWallet(alice, { type: "cash", name: "Cash" });
    const groceries = await systemCategory("groceries");

    const food = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-10",
      category_id: groceries,
      description: "100% juice",
      occurred_at: "2026-11-10T00:00:00.000Z",
    });

    const pay = await addTx(alice, {
      wallet_id: cash.id,
      amount: "500",
      description: "1000 pay",
      occurred_at: "2026-11-20T00:00:00.000Z",
    });

    const ids = async (query: string) => (await listTx(alice, query)).transactions.map((t) => t.id);

    expect(await ids("?type=income")).toEqual([pay.id]);
    expect(await ids("?type=expense")).toEqual([food.id]);
    expect(await ids(`?category_id=${groceries}`)).toEqual([food.id]);
    expect(await ids("?category_id=none")).toEqual([pay.id]);
    expect(await ids(`?wallet_id=${cash.id}`)).toEqual([pay.id]);

    expect(await ids("?date_from=2026-11-10T00:00:00Z&date_to=2026-11-20T00:00:00Z")).toEqual([
      food.id,
    ]);

    expect(await ids(`?search=${encodeURIComponent("0%")}`)).toEqual([food.id]);
  });

  it.each(["?cursor=nonsense", "?limit=0", "?limit=101", "?wallet_id=1"])(
    "rejects %s",
    async (query) => {
      expect((await alice.get(`/transactions${query}`)).statusCode).toBe(400);
    },
  );
});

describe("edit and delete", () => {
  it("edits a manual transaction, keeps the amounts consistent and audits it", async () => {
    const wallet = await createWallet(alice);
    const tx = await addTx(alice, { wallet_id: wallet.id, amount: "-10" });

    const res = await alice.patch(`/transactions/${tx.id}`, { amount: "-12", description: "tea" });

    expect(res.json()).toMatchObject({
      amount: "-12.00",
      settlement_amount: "-12.00",
      description: "tea",
    });

    const audit = await db
      .select()
      .from(transactionAuditLog)
      .where(eq(transactionAuditLog.action, "update"));

    expect(audit.map((a) => a.changes)).toEqual([
      {
        amount: { from: "-10.00", to: "-12.00" },
        settlement_amount: { from: "-10.00", to: "-12.00" },
        description: { from: "", to: "tea" },
      },
    ]);
  });

  it("asks for the new charge when the money of a foreign transaction changes", async () => {
    const wallet = await createWallet(alice);

    const tx = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-10",
      currency: "USD",
      settlement_amount: "-415",
    });

    expect((await alice.patch(`/transactions/${tx.id}`, { amount: "-11" })).statusCode).toBe(400);

    const unchangedMoney = await alice.patch(`/transactions/${tx.id}`, { description: "book" });

    expect(unchangedMoney.json()).toMatchObject({ settlement_amount: "-415.00" });

    const updated = await alice.patch(`/transactions/${tx.id}`, {
      amount: "-11",
      settlement_amount: "-456.50",
    });

    expect(updated.json()).toMatchObject({ amount: "-11.00", settlement_amount: "-456.50" });
  });

  it("moves between wallets of different currencies only with the new charge", async () => {
    const uah = await createWallet(alice);
    const usd = await createWallet(alice, { name: "Dollars", currency: "USD" });
    const tx = await addTx(alice, { wallet_id: uah.id, amount: "-100" });

    const refused = await alice.patch(`/transactions/${tx.id}`, { wallet_id: usd.id });

    expect(refused.statusCode).toBe(400);

    const moved = await alice.patch(`/transactions/${tx.id}`, {
      wallet_id: usd.id,
      settlement_amount: "-2.40",
    });

    expect(moved.json()).toMatchObject({
      currency: "UAH",
      amount: "-100.00",
      settlement_currency: "USD",
      settlement_amount: "-2.40",
    });
  });

  it("clears a category on request and remembers that the user chose", async () => {
    const wallet = await createWallet(alice);

    const tx = await addTx(alice, {
      wallet_id: wallet.id,
      amount: "-10",
      category_id: await systemCategory("groceries"),
    });

    const res = await alice.patch(`/transactions/${tx.id}`, { category_id: null });

    expect(res.json()).toMatchObject({ category_id: null, category_source: "manual" });
  });

  it("hides a deleted manual transaction and keeps its history", async () => {
    const wallet = await createWallet(alice);
    const tx = await addTx(alice, { wallet_id: wallet.id, amount: "-10" });

    expect((await alice.delete(`/transactions/${tx.id}`)).statusCode).toBe(204);
    expect(await db.select().from(transactions)).toMatchObject([{ deletedAt: expect.any(Date) }]);
    expect((await alice.delete(`/transactions/${tx.id}`)).statusCode).toBe(404);

    const audit = await db.select({ action: transactionAuditLog.action }).from(transactionAuditLog);

    expect(audit.map((a) => a.action).toSorted()).toEqual(["create", "delete"]);
  });

  it("only changes the category of a bank transaction", async () => {
    const wallet = await createWallet(alice);
    const id = await insertBankTx(wallet.id);

    const rewrite = await alice.patch(`/transactions/${id}`, { amount: "-1" });

    expect(rewrite.statusCode).toBe(409);
    expect(rewrite.json()).toMatchObject({ error: { code: "source_data_immutable" } });

    const recategorized = await alice.patch(`/transactions/${id}`, {
      category_id: await systemCategory("groceries"),
    });

    expect(recategorized.json()).toMatchObject({ amount: "-100.00", description: "SILPO 42" });
  });

  it("soft-deletes a bank transaction: hidden, out of the balance, still stored", async () => {
    const wallet = await createWallet(alice);
    const id = await insertBankTx(wallet.id);

    expect((await alice.delete(`/transactions/${id}`)).statusCode).toBe(204);

    expect((await listTx(alice)).transactions).toEqual([]);
    expect((await listWallets(alice))[0]?.balance).toBe("0.00");
    expect((await alice.patch(`/transactions/${id}`, { category_id: null })).statusCode).toBe(404);

    const [row] = await db.select().from(transactions);

    expect(row?.deletedAt).toBeInstanceOf(Date);
  });
});

describe("OpenAPI", () => {
  it("documents the new endpoints", async () => {
    const spec = (await app.inject({ method: "GET", url: "/docs/json" })).json<{
      paths: Record<string, object>;
    }>();

    expect(Object.keys(spec.paths)).toEqual(
      expect.arrayContaining([
        "/api/v1/wallets",
        "/api/v1/wallets/{id}",
        "/api/v1/categories",
        "/api/v1/transactions",
        "/api/v1/transactions/quick",
        "/api/v1/transactions/{id}",
      ]),
    );
  });
});

const errorCode = (res: { json: () => unknown }) =>
  (res.json() as { error: { code: string } }).error.code;

const quick = (walletId: string, extra: object = {}, key?: string) =>
  app.inject({
    method: "POST",
    url: "/api/v1/transactions/quick",
    headers: { ...alice.headers, ...(key ? { "idempotency-key": key } : {}) },
    payload: { wallet_id: walletId, amount: "-10.00", description: "x", ...extra },
  });

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

describe("limits of manual entry", () => {
  it("creates one row for a repeated Idempotency-Key, and refuses it for another request", async () => {
    const wallet = await createWallet(alice);

    const first = await quick(wallet.id, {}, "key-00000001");
    const again = await quick(wallet.id, {}, "key-00000001");

    expect([first.statusCode, again.statusCode]).toEqual([201, 201]);
    expect(again.json().id).toBe(first.json().id);
    expect(await db.select().from(transactions)).toHaveLength(1);

    const other = await quick(wallet.id, { amount: "-11.00" }, "key-00000001");

    expect(other.statusCode).toBe(409);
    expect(errorCode(other)).toBe("idempotency_key_reused");

    expect((await quick(wallet.id)).statusCode).toBe(201);
    expect(await db.select().from(transactions)).toHaveLength(2);
  });

  it("keeps the balance within what can be stored", async () => {
    const wallet = await createWallet(alice);

    expect((await quick(wallet.id, { amount: "999999999999.99" })).statusCode).toBe(201);

    const over = await quick(wallet.id, { amount: "999999999999.99" });

    expect(over.statusCode).toBe(400);
    expect(errorCode(over)).toBe("balance_out_of_range");
    expect(await db.select().from(transactions)).toHaveLength(1);

    const patched = await alice.patch(`/wallets/${wallet.id}`, {
      initial_balance: "999999999999.99",
    });

    expect(errorCode(patched)).toBe("balance_out_of_range");
  });

  it("takes dates up to tomorrow", async () => {
    const wallet = await createWallet(alice);

    expect((await quick(wallet.id, { occurred_at: inDays(1) })).statusCode).toBe(201);

    const later = await quick(wallet.id, { occurred_at: inDays(3) });

    expect(later.statusCode).toBe(400);
    expect(later.json().error.details).toMatchObject([{ path: "body.occurred_at" }]);
  });
});

describe("wallet names", () => {
  it("are not shared by two wallets of one user", async () => {
    const card = await createWallet(alice, { name: "Main card" });
    const cash = await createWallet(alice, { name: "Cash" });

    const second = await alice.post("/wallets", {
      name: " main  CARD ",
      type: "cash",
      currency: "UAH",
    });

    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ error: { code: "wallet_name_taken" } });

    expect((await alice.patch(`/wallets/${cash.id}`, { name: "Main card" })).statusCode).toBe(409);
    expect((await alice.patch(`/wallets/${card.id}`, { name: "MAIN CARD" })).statusCode).toBe(200);

    await createWallet(bob, { name: "Main card" });
  });
});

describe("payee name and query strings", () => {
  it("renames the payee and keeps the bank's description", async () => {
    const card = await createWallet(alice);

    const tx = await addTx(alice, {
      wallet_id: card.id,
      amount: "-10",
      description: "POS 1234 KYIV",
    });

    const renamed = await alice.patch(`/transactions/${tx.id}`, { merchant_name: "Silpo" });

    expect(renamed.json()).toMatchObject({ merchant_name: "Silpo", description: "POS 1234 KYIV" });

    const cleared = await alice.patch(`/transactions/${tx.id}`, { merchant_name: null });

    expect(cleared.json()).toMatchObject({ merchant_name: null });
  });

  it.each([
    "/transactions?from=2026-12-01T00:00:00Z",
    "/transactions?limt=5",
    "/wallets?archived=true",
    "/analytics/summary?date_from=2026-12-01&date_to=2026-12-31&from=2026-12-01",
  ])("refuses a parameter it does not know: %s", async (url) => {
    const response = await alice.get(url);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "validation_error" } });
  });
});

const listRows = async () =>
  (await alice.get("/transactions")).json<{ transactions: Record<string, unknown>[] }>()
    .transactions;

const postTransfer = (body: object, key?: string) =>
  app.inject({
    method: "POST",
    url: "/api/v1/transactions/transfer",
    headers: { ...alice.headers, ...(key ? { "idempotency-key": key } : {}) },
    payload: body,
  });

async function pair(currency = "UAH") {
  const from = await createWallet(alice, { name: "From" });
  const to = await createWallet(alice, { name: "To", currency });

  return { from_wallet_id: from.id, to_wallet_id: to.id, amount: "100" };
}

describe("creating a transfer in one request", () => {
  it("stores both sides, linked and dated alike, once per key", async () => {
    const body = { ...(await pair()), occurred_at: "2026-12-01T10:00:00.000Z" };

    const first = await postTransfer(body, "transfer-key-1");

    expect(first.statusCode).toBe(201);

    const { transaction, counterpart } = first.json();

    expect(transaction).toMatchObject({
      amount: "-100.00",
      transfer_transaction_id: counterpart.id,
    });

    expect(counterpart).toMatchObject({
      amount: "100.00",
      occurred_at: transaction.occurred_at,
      transfer_transaction_id: transaction.id,
    });

    expect((await postTransfer(body, "transfer-key-1")).json().counterpart.id).toBe(counterpart.id);
    expect(await listRows()).toHaveLength(2);
    expect((await postTransfer({ ...body, amount: "5" }, "transfer-key-1")).statusCode).toBe(409);
  });

  it("needs the credited amount when the currencies differ", async () => {
    const body = await pair("USD");

    expect((await postTransfer(body)).statusCode).toBe(400);

    const done = await postTransfer({ ...body, received_amount: "2.40" });

    expect(done.json().counterpart).toMatchObject({ amount: "2.40", currency: "USD" });
  });

  it("stores nothing when the second side cannot be stored", async () => {
    const body = await pair("JPY");

    expect((await postTransfer({ ...body, received_amount: "1.5" })).statusCode).toBe(400);
    expect(await listRows()).toHaveLength(0);
  });

  it("refuses one wallet twice, a negative amount and another user's wallet", async () => {
    const body = await pair();
    const other = await createWallet(bob);

    expect((await postTransfer({ ...body, to_wallet_id: body.from_wallet_id })).statusCode).toBe(
      400,
    );
    expect((await postTransfer({ ...body, amount: "-100" })).statusCode).toBe(400);
    expect((await postTransfer({ ...body, to_wallet_id: other.id })).statusCode).toBe(404);
    expect(await listRows()).toHaveLength(0);
  });
});
