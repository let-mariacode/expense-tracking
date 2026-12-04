import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import type * as Pacer from "../../shared/async/pacer.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { fakeNbu, rate } from "../../test/rates.js";
import { createTestApp, createTestDatabase } from "../../test/test-app.js";
import { createAnalyticsRepository } from "./analytics.repository.js";

const pacing = vi.hoisted(() => ({ pauses: 0 }));

// A zero time slice: every loop gives up the event loop after every single item.
vi.mock("../../shared/async/pacer.js", async (importOriginal) => {
  const actual = await importOriginal<typeof Pacer>();

  const createPacer = () => {
    const pace = actual.createPacer(0);

    return () => {
      pacing.pauses++;

      return pace();
    };
  };

  return {
    createPacer,
    forEachPaced: <T>(items: Iterable<T>, work: (item: T) => void) =>
      actual.forEachPaced(items, work, createPacer()),
  };
});

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let client: TestClient;

const nbu = fakeNbu({
  "2026-12-01": [rate("USD", "40.005", "2026-12-01")],
  "2026-12-02": [rate("USD", "41.015", "2026-12-02")],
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

  client = await registerClient(app, "paced@example.com");

  const created = await client.post("/wallets", { name: "USD", type: "cash", currency: "USD" });
  const walletId = created.json<{ id: string }>().id;

  for (const [amount, day] of [
    ["-1", "01"],
    ["-1", "01"],
    ["-3", "02"],
    ["2", "02"],
    // No rate is published for this day.
    ["-9", "03"],
  ]) {
    const res = await client.post("/transactions/quick", {
      wallet_id: walletId,
      amount,
      description: "paced",
      occurred_at: `2026-12-${day}T09:00:00Z`,
    });

    if (res.statusCode !== 201) throw new Error(res.body);
  }
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

const range = "from=2026-12-01&to=2026-12-03";

describe("reading a range in pages", () => {
  it.each([1, 2, 5, 100])("returns every row once with pages of %i", async (pageSize) => {
    const query = {
      from: "2026-12-01",
      to: "2026-12-03",
      timezone: "Europe/Kyiv",
      excludeTransfers: false,
    };

    const rows = await createAnalyticsRepository(db, { pageSize }).findInRange(
      client.userId,
      query,
    );

    // Two of the rows share one instant, so a page can end between them.
    expect(rows.map((row) => row.amount).toSorted()).toEqual([
      "-1.00",
      "-1.00",
      "-3.00",
      "-9.00",
      "2.00",
    ]);
    expect(new Set(rows.map((row) => row.id)).size).toBe(5);
  });
});

describe("analytics that pauses between items", () => {
  it("gives the same summary: each amount rounded once, then added", async () => {
    pacing.pauses = 0;

    const res = await client.get(`/analytics/summary?${range}`);

    // Half-even per transaction: 40.005 -> 40.00 (twice), 123.045 -> 123.04, 82.03.
    expect(res.json()).toMatchObject({
      total_expenses: "203.04",
      total_income: "82.03",
      net: "-121.01",
      expense_count: 3,
      income_count: 1,
      unconverted: { count: 1 },
    });

    expect(pacing.pauses).toBeGreaterThan(10);
  });

  it("gives the same series", async () => {
    const res = await client.get(`/analytics/trends?${range}`);

    expect(res.json<{ series: object[] }>().series).toEqual([
      { period: "2026-12-01", expenses: "80.00", income: "0.00", net: "-80.00" },
      { period: "2026-12-02", expenses: "123.04", income: "82.03", net: "-41.01" },
      { period: "2026-12-03", expenses: "0.00", income: "0.00", net: "0.00" },
    ]);
  });
});
