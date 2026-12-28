import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { exchangeRates, transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { fakeNbu, rate } from "../../test/rates.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;

const nbu = fakeNbu({
  "2026-12-01": [rate("USD", "40", "2026-12-01"), rate("EUR", "44", "2026-12-01")],
  "2026-12-02": [rate("USD", "41", "2026-12-02"), rate("EUR", "45", "2026-12-02")],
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

  nbu.state.down = false;

  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");
});

interface Summary {
  from: string;
  to: string;
  timezone: string;
  display_currency: string;
  exclude_transfers: boolean;
  total_expenses: string;
  total_income: string;
  net: string;
  expense_count: number;
  income_count: number;
  expense_categories: {
    category_id: string | null;
    total: string;
    percentage: string;
    count: number;
  }[];
  income_categories: {
    category_id: string | null;
    total: string;
    percentage: string;
    count: number;
  }[];
  unconverted: {
    count: number;
    by_currency: { currency: string; count: number; reason: string }[];
  };
}

interface Trends {
  interval: string;
  series: { period: string; expenses: string; income: string; net: string }[];
  unconverted: Summary["unconverted"];
}

async function wallet(client: TestClient, currency: string, name = `${currency} wallet`) {
  const res = await client.post("/wallets", { name, type: "bank_card", currency });

  expect(res.statusCode).toBe(201);

  return res.json<{ id: string }>().id;
}

async function systemCategory(client: TestClient, kind: "expense" | "income", index = 0) {
  const res = await client.get("/categories");

  const list = res.json<{ categories: { id: string; kind: string; is_system: boolean }[] }>();

  const found = list.categories.filter((category) => category.is_system && category.kind === kind);

  const category = found[index];

  if (!category) throw new Error("No such system category");

  return category.id;
}

async function add(
  client: TestClient,
  walletId: string,
  amount: string,
  occurredAt: string,
  categoryId?: string,
) {
  const res = await client.post("/transactions/quick", {
    wallet_id: walletId,
    amount,
    occurred_at: occurredAt,
    description: "test",
    ...(categoryId ? { category_id: categoryId } : {}),
  });

  expect(res.statusCode).toBe(201);

  return res.json<{ id: string }>().id;
}

const summary = async (client: TestClient, query: string) => {
  const res = await client.get(`/analytics/summary?${query}`);

  expect(res.statusCode).toBe(200);

  return res.json<Summary>();
};

describe("GET /analytics/summary", () => {
  it("requires authentication", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/v1/analytics/summary?date_from=2026-12-01&date_to=2026-12-31",
    });

    expect(res.statusCode).toBe(401);
  });

  it("converts each transaction at its own day's NBU rate before adding up", async () => {
    const uah = await wallet(alice, "UAH");
    const usd = await wallet(alice, "USD");
    const food = await systemCategory(alice, "expense", 0);
    const transport = await systemCategory(alice, "expense", 1);
    const salary = await systemCategory(alice, "income", 0);

    await add(alice, uah, "-100", "2026-12-01T10:00:00Z", food);
    await add(alice, usd, "-10", "2026-12-01T12:00:00Z", food);
    await add(alice, uah, "1000", "2026-12-02T09:00:00Z", salary);
    await add(alice, usd, "-5", "2026-12-02T09:00:00Z", transport);

    const result = await summary(alice, "date_from=2026-12-01&date_to=2026-12-31");

    expect(result).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
      timezone: "Europe/Kyiv",
      display_currency: "UAH",
      exclude_transfers: false,
      total_expenses: "705.00",
      total_income: "1000.00",
      net: "295.00",
      expense_count: 3,
      income_count: 1,
      unconverted: { count: 0, by_currency: [] },
    });

    expect(result.expense_categories).toEqual([
      { category_id: food, total: "500.00", percentage: "70.92", count: 2 },
      { category_id: transport, total: "205.00", percentage: "29.08", count: 1 },
    ]);

    expect(result.income_categories).toEqual([
      { category_id: salary, total: "1000.00", percentage: "100.00", count: 1 },
    ]);
  });

  it("converts into another display currency through UAH, one transaction at a time", async () => {
    const uah = await wallet(alice, "UAH");
    const usd = await wallet(alice, "USD");

    await add(alice, uah, "-410", "2026-12-02T09:00:00Z");
    await add(alice, usd, "-3", "2026-12-01T09:00:00Z");

    const result = await summary(
      alice,
      "date_from=2026-12-01&date_to=2026-12-02&display_currency=USD",
    );

    expect(result).toMatchObject({ display_currency: "USD", total_expenses: "13.00" });
  });

  it("uses the base currency when no display currency is given", async () => {
    await alice.patch("/users/me", { base_currency: "USD" });

    const uah = await wallet(alice, "UAH");

    await add(alice, uah, "-82", "2026-12-02T09:00:00Z");

    expect(await summary(alice, "date_from=2026-12-02&date_to=2026-12-02")).toMatchObject({
      display_currency: "USD",
      total_expenses: "2.00",
    });
  });

  it("leaves transactions without a rate out and reports them", async () => {
    const uah = await wallet(alice, "UAH");
    const usd = await wallet(alice, "USD");

    await add(alice, uah, "-100", "2026-12-01T10:00:00Z");
    await add(alice, usd, "-10", "2026-11-20T10:00:00Z");

    const result = await summary(alice, "date_from=2026-11-01&date_to=2026-12-31");

    expect(result.total_expenses).toBe("100.00");

    expect(result.unconverted).toEqual({
      count: 1,
      by_currency: [{ currency: "USD", count: 1, reason: "not_published" }],
    });
  });

  it("reports provider_unavailable when the NBU cannot be reached", async () => {
    const usd = await wallet(alice, "USD");

    await add(alice, usd, "-10", "2026-11-25T10:00:00Z");

    nbu.state.down = true;

    const result = await summary(alice, "date_from=2026-11-01&date_to=2026-11-30");

    expect(result.total_expenses).toBe("0.00");

    expect(result.unconverted.by_currency).toEqual([
      { currency: "USD", count: 1, reason: "provider_unavailable" },
    ]);
  });

  it("leaves transfers out only when asked", async () => {
    const card = await wallet(alice, "UAH", "Card");
    const cash = await wallet(alice, "UAH", "Cash");

    const out = await add(alice, card, "-500", "2026-12-01T10:00:00Z");
    const into = await add(alice, cash, "500", "2026-12-01T10:00:00Z");

    await add(alice, card, "-50", "2026-12-01T11:00:00Z");

    expect(
      (await alice.put(`/transactions/${out}/transfer`, { transfer_transaction_id: into }))
        .statusCode,
    ).toBe(200);

    expect(await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).toMatchObject({
      total_expenses: "550.00",
      total_income: "500.00",
      exclude_transfers: false,
    });

    expect(
      await summary(alice, "date_from=2026-12-01&date_to=2026-12-01&exclude_transfers=true"),
    ).toMatchObject({
      total_expenses: "50.00",
      total_income: "0.00",
      expense_count: 1,
      income_count: 0,
      exclude_transfers: true,
    });
  });

  it("groups uncategorized transactions under a null category", async () => {
    const uah = await wallet(alice, "UAH");

    await add(alice, uah, "-30", "2026-12-01T10:00:00Z");

    expect(
      (await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).expense_categories,
    ).toEqual([{ category_id: null, total: "30.00", percentage: "100.00", count: 1 }]);
  });

  it("puts a transaction on the day of the user's time zone", async () => {
    const uah = await wallet(alice, "UAH");

    await add(alice, uah, "-70", "2026-12-01T22:30:00Z");

    expect((await summary(alice, "date_from=2026-12-02&date_to=2026-12-02")).total_expenses).toBe(
      "70.00",
    );

    expect((await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).total_expenses).toBe(
      "0.00",
    );

    const res = await alice.patch("/users/me", { timezone: "UTC" });

    expect(res.statusCode).toBe(200);

    expect(await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).toMatchObject({
      timezone: "UTC",
      total_expenses: "70.00",
    });

    expect((await summary(alice, "date_from=2026-12-02&date_to=2026-12-02")).total_expenses).toBe(
      "0.00",
    );
  });

  it("includes the whole last day and excludes the day after", async () => {
    const uah = await wallet(alice, "UAH");

    await add(alice, uah, "-1", "2026-11-30T21:59:59Z");
    await add(alice, uah, "-2", "2026-11-30T22:00:00Z");
    await add(alice, uah, "-4", "2026-12-01T21:59:59Z");
    await add(alice, uah, "-8", "2026-12-01T22:00:00Z");

    expect((await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).total_expenses).toBe(
      "6.00",
    );
  });

  it("counts only the user's own live transactions", async () => {
    const mine = await wallet(alice, "UAH");
    const theirs = await wallet(bob, "UAH");

    await add(alice, mine, "-10", "2026-12-01T10:00:00Z");
    await add(bob, theirs, "-999", "2026-12-01T10:00:00Z");

    await db.insert(transactions).values({
      userId: alice.userId,
      walletId: mine,
      occurredAt: new Date("2026-12-01T11:00:00Z"),
      source: "import",
      amount: "-500.00",
      currency: "UAH",
      settlementAmount: "-500.00",
      settlementCurrency: "UAH",
      deletedAt: new Date(),
    });

    expect((await summary(alice, "date_from=2026-12-01&date_to=2026-12-01")).total_expenses).toBe(
      "10.00",
    );
  });

  it("counts one wallet when asked, and nothing from another user's wallet", async () => {
    const card = await wallet(alice, "UAH");
    const cash = await wallet(alice, "UAH", "Cash");
    const theirs = await wallet(bob, "UAH");

    await add(alice, card, "-10", "2026-12-01T10:00:00Z");
    await add(alice, cash, "-3", "2026-12-01T10:00:00Z");
    await add(bob, theirs, "-999", "2026-12-01T10:00:00Z");

    const range = "date_from=2026-12-01&date_to=2026-12-01";

    expect((await summary(alice, `${range}&wallet_id=${cash}`)).total_expenses).toBe("3.00");
    expect((await summary(alice, `${range}&wallet_id=${theirs}`)).total_expenses).toBe("0.00");

    const trends = await alice.get(`/analytics/trends?${range}&wallet_id=${card}`);

    expect(trends.json()).toMatchObject({ series: [{ expenses: "10.00" }] });
  });

  it("works with currencies that have no minor units", async () => {
    const jpy = await wallet(alice, "JPY");

    await add(alice, jpy, "-1000", "2026-12-01T10:00:00Z");

    expect(
      await summary(alice, "date_from=2026-12-01&date_to=2026-12-01&display_currency=JPY"),
    ).toMatchObject({
      total_expenses: "1000",
      net: "-1000",
    });
  });

  it.each([
    ["missing from", "to=2026-12-31"],
    ["missing to", "date_from=2026-12-01"],
    ["a date that does not exist", "date_from=2026-02-30&date_to=2026-03-01"],
    ["a malformed date", "date_from=2026-12-1&date_to=2026-12-31"],
    ["from after to", "date_from=2026-12-31&date_to=2026-12-01"],
    ["a range longer than 1830 days", "date_from=2020-01-01&date_to=2026-12-31"],
    ["an unknown currency", "date_from=2026-12-01&date_to=2026-12-31&display_currency=XYZ"],
    ["a bad exclude_transfers", "date_from=2026-12-01&date_to=2026-12-31&exclude_transfers=yes"],
  ])("rejects %s", async (_name, query) => {
    const res = await alice.get(`/analytics/summary?${query}`);

    expect(res.statusCode).toBe(400);
  });
});

describe("linked refunds", () => {
  it("reduce the expenses of the purchase's category instead of counting as income", async () => {
    const uah = await wallet(alice, "UAH");
    const food = await systemCategory(alice, "expense", 0);
    const transport = await systemCategory(alice, "expense", 1);

    const purchase = await add(alice, uah, "-100", "2026-12-01T10:00:00Z", food);

    await add(alice, uah, "-50", "2026-12-01T11:00:00Z", transport);

    const refund = await add(alice, uah, "30", "2026-12-02T10:00:00Z");

    expect(await summary(alice, "date_from=2026-12-01&date_to=2026-12-31")).toMatchObject({
      total_expenses: "150.00",
      total_income: "30.00",
    });

    expect((await alice.patch(`/transactions/${refund}`, { refund_of: purchase })).statusCode).toBe(
      200,
    );

    const result = await summary(alice, "date_from=2026-12-01&date_to=2026-12-31");

    expect(result).toMatchObject({
      total_expenses: "120.00",
      total_income: "0.00",
      net: "-120.00",
      expense_count: 2,
      income_count: 0,
    });

    expect(result.expense_categories).toEqual([
      { category_id: food, total: "70.00", percentage: "58.33", count: 1 },
      { category_id: transport, total: "50.00", percentage: "41.67", count: 1 },
    ]);

    const trends = await alice.get(
      "/analytics/trends?date_from=2026-12-01&date_to=2026-12-31&interval=month",
    );

    expect(trends.json<Trends>().series).toEqual([
      { period: "2026-12", expenses: "120.00", income: "0.00", net: "-120.00" },
    ]);
  });
});

describe("GET /analytics/trends", () => {
  it("returns one point per day, with zeros for quiet days", async () => {
    const uah = await wallet(alice, "UAH");
    const usd = await wallet(alice, "USD");

    await add(alice, uah, "-100", "2026-12-01T10:00:00Z");
    await add(alice, usd, "-10", "2026-12-01T12:00:00Z");
    await add(alice, uah, "1000", "2026-12-03T09:00:00Z");

    const res = await alice.get(
      "/analytics/trends?date_from=2026-12-01&date_to=2026-12-04&interval=day",
    );

    expect(res.statusCode).toBe(200);

    expect(res.json<Trends>()).toMatchObject({
      interval: "day",
      series: [
        { period: "2026-12-01", expenses: "500.00", income: "0.00", net: "-500.00" },
        { period: "2026-12-02", expenses: "0.00", income: "0.00", net: "0.00" },
        { period: "2026-12-03", expenses: "0.00", income: "1000.00", net: "1000.00" },
        { period: "2026-12-04", expenses: "0.00", income: "0.00", net: "0.00" },
      ],
      unconverted: { count: 0 },
    });
  });

  it("defaults to days", async () => {
    const res = await alice.get("/analytics/trends?date_from=2026-12-01&date_to=2026-12-02");

    expect(res.json<Trends>().interval).toBe("day");
    expect(res.json<Trends>().series).toHaveLength(2);
  });

  it("returns one point per calendar month in the user's time zone", async () => {
    const uah = await wallet(alice, "UAH");

    await add(alice, uah, "-10", "2026-10-15T10:00:00Z");
    await add(alice, uah, "-20", "2026-11-30T22:30:00Z");
    await add(alice, uah, "300", "2026-12-02T10:00:00Z");

    const res = await alice.get(
      "/analytics/trends?date_from=2026-10-01&date_to=2026-12-31&interval=month",
    );

    expect(res.json<Trends>().series).toEqual([
      { period: "2026-10", expenses: "10.00", income: "0.00", net: "-10.00" },
      { period: "2026-11", expenses: "0.00", income: "0.00", net: "0.00" },
      { period: "2026-12", expenses: "20.00", income: "300.00", net: "280.00" },
    ]);

    await alice.patch("/users/me", { timezone: "UTC" });

    const utc = await alice.get(
      "/analytics/trends?date_from=2026-10-01&date_to=2026-12-31&interval=month",
    );

    expect(utc.json<Trends>().series.map((point) => point.expenses)).toEqual([
      "10.00",
      "20.00",
      "0.00",
    ]);
  });

  it("spans a year boundary", async () => {
    const res = await alice.get(
      "/analytics/trends?date_from=2026-11-15&date_to=2027-02-10&interval=month",
    );

    expect(res.json<Trends>().series.map((point) => point.period)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
      "2027-02",
    ]);
  });

  it("reports transactions it could not convert", async () => {
    const usd = await wallet(alice, "USD");

    await add(alice, usd, "-10", "2026-11-20T10:00:00Z");

    const res = await alice.get(
      "/analytics/trends?date_from=2026-11-01&date_to=2026-11-30&interval=month",
    );

    expect(res.json<Trends>().unconverted).toEqual({
      count: 1,
      by_currency: [{ currency: "USD", count: 1, reason: "not_published" }],
    });
  });

  it("leaves transfers out when asked", async () => {
    const card = await wallet(alice, "UAH", "Card");
    const cash = await wallet(alice, "UAH", "Cash");

    const out = await add(alice, card, "-500", "2026-12-01T10:00:00Z");
    const into = await add(alice, cash, "500", "2026-12-01T10:00:00Z");

    await alice.put(`/transactions/${out}/transfer`, { transfer_transaction_id: into });

    const res = await alice.get(
      "/analytics/trends?date_from=2026-12-01&date_to=2026-12-01&exclude_transfers=true",
    );

    expect(res.json<Trends>().series).toEqual([
      { period: "2026-12-01", expenses: "0.00", income: "0.00", net: "0.00" },
    ]);
  });

  it("limits daily series to 366 days, but not monthly ones", async () => {
    expect(
      (await alice.get("/analytics/trends?date_from=2025-11-30&date_to=2026-12-01&interval=day"))
        .statusCode,
    ).toBe(400);

    expect(
      (await alice.get("/analytics/trends?date_from=2025-12-01&date_to=2026-12-01&interval=day"))
        .statusCode,
    ).toBe(200);

    expect(
      (await alice.get("/analytics/trends?date_from=2025-01-01&date_to=2026-12-01&interval=month"))
        .statusCode,
    ).toBe(200);
  });

  it.each([
    ["an unknown interval", "date_from=2026-12-01&date_to=2026-12-31&interval=week"],
    ["from after to", "date_from=2026-12-31&date_to=2026-12-01"],
  ])("rejects %s", async (_name, query) => {
    expect((await alice.get(`/analytics/trends?${query}`)).statusCode).toBe(400);
  });
});

describe("GET /analytics/top-expenses", () => {
  const top = async (query: string) => {
    const res = await alice.get(`/analytics/top-expenses?${query}`);

    expect(res.statusCode).toBe(200);

    return res.json<{ expenses: { transaction: { id: string }; amount: string }[] }>().expenses;
  };

  it("finds the largest purchase behind more than a thousand newer ones", async () => {
    const uah = await wallet(alice, "UAH");

    const oldest = await add(alice, uah, "-9000", "2026-12-01T08:00:00Z");

    const [template] = await db.select().from(transactions);

    await db.insert(transactions).values(
      Array.from({ length: 1_200 }, () => ({
        userId: template!.userId,
        walletId: uah,
        source: "manual" as const,
        occurredAt: new Date("2026-12-02T09:00:00Z"),
        amount: "-10",
        currency: "UAH",
        settlementAmount: "-10",
        settlementCurrency: "UAH",
        description: "test",
        normalizedDescription: "test",
      })),
    );

    const [first, ...rest] = await top("date_from=2026-12-01&date_to=2026-12-31");

    expect(first).toMatchObject({ transaction: { id: oldest }, amount: "9000.00" });
    expect(rest).toHaveLength(4);
  });

  it("ranks in the display currency, less refunds, within the owner's data", async () => {
    const uah = await wallet(alice, "UAH");
    const usd = await wallet(alice, "USD");

    const hryvnias = await add(alice, uah, "-500", "2026-12-01T09:00:00Z");
    const dollars = await add(alice, usd, "-20", "2026-12-01T10:00:00Z");
    const returned = await add(alice, uah, "-900", "2026-12-02T09:00:00Z");
    const refund = await add(alice, uah, "850", "2026-12-02T10:00:00Z");

    await db
      .update(transactions)
      .set({ refundOfTransactionId: returned })
      .where(eq(transactions.id, refund));

    const result = await top("date_from=2026-12-01&date_to=2026-12-31");

    expect(result.map((entry) => [entry.transaction.id, entry.amount])).toEqual([
      [dollars, "800.00"],
      [hryvnias, "500.00"],
      [returned, "50.00"],
    ]);

    const other = await bob.get("/analytics/top-expenses?date_from=2026-12-01&date_to=2026-12-31");

    expect(other.json()).toMatchObject({ expenses: [] });
  });
});
