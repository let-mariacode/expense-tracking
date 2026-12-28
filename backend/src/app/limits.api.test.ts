import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../infrastructure/database/client.js";
import { imports } from "../infrastructure/database/schema/index.js";
import { syncNbuRatesJob } from "../modules/currencies/exchange-rates.job.js";
import { createRateCache } from "../modules/currencies/rate-cache.js";
import { createRatesService, MAX_INLINE_DATES } from "../modules/currencies/rates.service.js";
import type { HistoricalRateProvider } from "../modules/currencies/rates.types.js";
import {
  MAX_IMPORTS_PER_DAY,
  MAX_UNFINISHED_IMPORTS,
} from "../modules/statement-import/readers/limits.js";
import { registerClient, type TestClient } from "../test/api-client.js";
import { createTestApp, createTestDatabase, truncateAll } from "../test/test-app.js";

let db: Database;
let closeDb: () => Promise<void>;

const silent = { info() {}, warn() {}, error() {} };

const NOW = new Date("2026-12-10T12:00:00Z");

const asked: string[] = [];

const historical: HistoricalRateProvider = {
  name: "nbu",

  async fetchRates(date) {
    asked.push(date);

    return [{ currency: "USD", rate: "41.5", effectiveAt: new Date(`${date}T00:00:00Z`) }];
  },
};

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(async () => {
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);
  asked.length = 0;
});

describe("requests of one account", () => {
  it("answers 429 above the limit, and leaves other accounts alone", async () => {
    const app = await createTestApp(db, { userRateLimit: { max: 5, windowSeconds: 60 } });

    const busy = await registerClient(app, "busy@example.test");
    const quiet = await registerClient(app, "quiet@example.test");

    const statuses: number[] = [];

    for (let request = 0; request < 7; request++) {
      statuses.push((await busy.get("/wallets")).statusCode);
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200, 429, 429]);
    expect((await quiet.get("/wallets")).statusCode).toBe(200);

    await app.close();
  });
});

describe("import quota", () => {
  async function upload(user: TestClient, walletId: string) {
    return user.upload(
      "/transactions/import",
      { wallet_id: walletId, bank_format: "privatbank" },
      { name: "statement.csv", type: "text/csv", content: Buffer.from("a,b\n1,2\n") },
    );
  }

  async function setUp() {
    const app = await createTestApp(db, {}, { enqueueImport: async () => {} });
    const user = await registerClient(app, "uploader@example.test");

    const wallet = await user.post("/wallets", {
      name: "Card",
      type: "bank_card",
      currency: "UAH",
      initial_balance: "0",
    });

    return { app, user, walletId: wallet.json<{ id: string }>().id };
  }

  it("limits the files waiting to be read", async () => {
    const { app, user, walletId } = await setUp();

    for (let file = 0; file < MAX_UNFINISHED_IMPORTS; file++) {
      expect((await upload(user, walletId)).statusCode).toBe(202);
    }

    const refused = await upload(user, walletId);

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ error: { code: "import_quota" } });

    await app.close();
  });

  it("limits the files of one day, finished ones included", async () => {
    const { app, user, walletId } = await setUp();

    for (let file = 0; file < MAX_IMPORTS_PER_DAY; file++) {
      expect((await upload(user, walletId)).statusCode).toBe(202);

      await db
        .update(imports)
        .set({ status: "completed", fileContent: null })
        .where(eq(imports.userId, user.userId));
    }

    expect((await upload(user, walletId)).statusCode).toBe(429);

    await app.close();
  });
});

describe("NBU requests", () => {
  const service = (requestBackfill?: (dates: string[]) => Promise<void>) =>
    createRatesService({
      db,
      historical,
      current: { name: "monobank", fetchCurrentRates: async () => [] },
      cache: createRateCache(undefined, silent),
      logger: silent,
      now: () => NOW,
      requestBackfill,
    });

  const onDay = (day: number) => ({
    id: `item-${day}`,
    occurredAt: new Date(Date.UTC(2026, 8, 1 + day, 12)),
    amount: "-100.00",
    currency: "USD",
  });

  it("are never made for a day that has not come", async () => {
    await db.execute("DELETE FROM exchange_rates");

    const result = await service().getHistorical("2026-12-11", ["USD"]);

    expect(result.get("USD")).toEqual({ ok: false, reason: "not_published" });
    expect(asked).toEqual([]);
  });

  it("leave the days beyond a few to the background job", async () => {
    await db.execute("DELETE FROM exchange_rates");

    const handed: string[][] = [];

    const rates = service(async (dates) => void handed.push(dates));

    const items = Array.from({ length: MAX_INLINE_DATES + 9 }, (_, day) => onDay(day));

    const converted = await rates.convertAtTransactionDates(items, "UAH");

    expect(asked).toHaveLength(MAX_INLINE_DATES);
    expect(handed).toHaveLength(1);
    expect(handed[0]).toHaveLength(9);

    expect([...converted.values()].filter((c) => c.status === "rate_unavailable")).toHaveLength(9);

    const job = syncNbuRatesJob({ db, ratesService: rates, now: () => NOW });

    await job.run({ dates: handed[0] }, { logger: silent } as never);

    const after = await rates.convertAtTransactionDates(items, "UAH");

    expect([...after.values()].every((c) => c.status === "ok")).toBe(true);
  });
});
