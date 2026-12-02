import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import { exchangeRates } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { fakeMonobank, fakeNbu, rate } from "../../test/rates.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let client: TestClient;

const nbu = fakeNbu({
  "2026-11-30": [rate("USD", "41.25"), rate("EUR", "45")],
});

const mono = fakeMonobank([rate("USD", "41.4", "2026-12-02"), rate("EUR", "48", "2026-12-02")]);

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());

  app = await createTestApp(
    db,
    {},
    {
      rateProviders: { historical: nbu.provider, current: mono.provider },
      now: () => new Date("2026-12-02T10:00:00Z"),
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
  mono.state.down = false;
  nbu.fetchRates.mockClear();
  mono.fetchCurrentRates.mockClear();

  client = await registerClient(app, "rates@example.com");
});

async function wallet(currency: string, initial_balance = "0") {
  const res = await client.post("/wallets", {
    name: `${currency} wallet`,
    type: "bank_card",
    currency,
    initial_balance,
  });

  return res.json<{ id: string }>().id;
}

describe("GET /currencies/rates", () => {
  it("requires authentication", async () => {
    expect((await app.inject({ method: "GET", url: "/api/v1/currencies/rates" })).statusCode).toBe(
      401,
    );
  });

  it("returns the stored NBU rates of a date", async () => {
    const res = await client.get("/currencies/rates?date=2026-11-30&currencies=USD,PLN");

    expect(res.statusCode).toBe(200);

    expect(res.json()).toMatchObject({
      base: "UAH",
      mode: "historical",
      date: "2026-11-30",
      rates: [{ currency: "USD", rate: "41.25", provider: "nbu", stale: false }],
      unavailable: [{ currency: "PLN", reason: "not_published" }],
    });
  });

  it("returns current rates with provider and time, and the stale flag", async () => {
    const res = await client.get("/currencies/rates?currencies=EUR");

    expect(res.json()).toMatchObject({
      mode: "current",
      date: null,
      rates: [{ currency: "EUR", rate: "48", provider: "monobank", stale: false }],
    });

    expect(res.json<{ rates: { fetched_at: string }[] }>().rates[0]?.fetched_at).toBe(
      "2026-12-02T10:00:00.000Z",
    );
  });

  it("lists every currency the live source quotes when none is asked for", async () => {
    const res = await client.get("/currencies/rates");

    expect(res.json<{ rates: { currency: string }[]; unavailable: unknown[] }>()).toMatchObject({
      rates: [{ currency: "USD" }, { currency: "EUR" }],
      unavailable: [],
    });
  });

  it("validates the query", async () => {
    expect((await client.get("/currencies/rates?date=2026-02-30")).statusCode).toBe(400);
    expect((await client.get("/currencies/rates?date=30.11.2026")).statusCode).toBe(400);
    expect((await client.get("/currencies/rates?currencies=usd,ZZZ")).statusCode).toBe(400);
  });
});

describe("display_currency on transactions", () => {
  it("adds each transaction converted at the NBU rate of its own day", async () => {
    const eur = await wallet("EUR");

    await client.post("/transactions/quick", {
      wallet_id: eur,
      amount: "-100.00",
      description: "a",
      occurred_at: "2026-11-30T12:00:00Z",
    });
    await client.post("/transactions/quick", {
      wallet_id: eur,
      amount: "-10.00",
      description: "b",
      occurred_at: "2026-11-29T12:00:00Z",
    });

    const res = await client.get("/transactions?display_currency=USD");

    expect(res.statusCode).toBe(200);

    const rows = res.json<{
      transactions: { description: string; amount: string; converted: unknown }[];
    }>().transactions;

    expect(rows.find((r) => r.description === "a")).toMatchObject({
      amount: "-100.00",
      converted: { status: "ok", amount: "-109.09", currency: "USD", rate_date: "2026-11-30" },
    });

    // 29 November has no stored or published rate: a marker, not another day's rate.
    expect(rows.find((r) => r.description === "b")?.converted).toEqual({
      status: "rate_unavailable",
      currency: "USD",
      reason: "not_published",
      missing_currencies: ["EUR", "USD"],
    });
  });

  it("omits the field without display_currency and rejects a bad code", async () => {
    const usd = await wallet("USD");

    await client.post("/transactions/quick", { wallet_id: usd, amount: "-1.00" });

    expect(bodyOf(await client.get("/transactions")).transactions[0]).not.toHaveProperty(
      "converted",
    );

    expect((await client.get("/transactions?display_currency=KWD")).statusCode).toBe(400);
  });

  it("answers rate_unavailable (not an error) when the NBU is down", async () => {
    nbu.state.down = true;

    const usd = await wallet("USD");

    await client.post("/transactions/quick", {
      wallet_id: usd,
      amount: "-1.00",
      occurred_at: "2026-11-20T12:00:00Z",
    });

    const body = bodyOf(await client.get("/transactions?display_currency=UAH"));

    expect(body.transactions[0]?.converted).toMatchObject({
      status: "rate_unavailable",
      reason: "provider_unavailable",
    });
  });
});

describe("display_currency on wallets", () => {
  it("converts balances at current rates with provider and time", async () => {
    await wallet("EUR", "100.00");

    const body = (await client.get("/wallets?display_currency=UAH")).json<{
      wallets: { converted_balance: unknown }[];
    }>();

    expect(body.wallets[0]?.converted_balance).toEqual({
      status: "ok",
      amount: "4800.00",
      currency: "UAH",
      rate: "48",
      providers: ["monobank"],
      as_of: "2026-12-02T10:00:00.000Z",
      stale: false,
    });
  });

  it("keeps the plain list unchanged without display_currency", async () => {
    await wallet("EUR", "100.00");

    const wallets = (await client.get("/wallets")).json<{ wallets: object[] }>().wallets;

    expect(wallets[0]).not.toHaveProperty("converted_balance");
    expect(mono.fetchCurrentRates).not.toHaveBeenCalled();
  });
});

function bodyOf(response: { json<T>(): T }) {
  return response.json<{ transactions: { converted?: unknown }[] }>();
}
