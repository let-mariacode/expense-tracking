import { eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import {
  exchangeRates,
  transactions,
  users,
  wallets,
} from "../../infrastructure/database/schema/index.js";
import { fakeMonobank, fakeNbu, memoryRateStore, rate } from "../../test/rates.js";
import { createTestDatabase, truncateAll } from "../../test/test-app.js";
import { SYNC_NBU_RATES_JOB, syncNbuRatesJob, syncNbuRatesSchedule } from "./exchange-rates.job.js";
import { createRateCache } from "./rate-cache.js";
import { createRatesService } from "./rates.service.js";

const logger = pino({ level: "silent" });
const NOW = new Date("2026-12-02T10:00:00Z");

let db: Database;
let closeDb: () => Promise<void>;
let walletIds: { usd: string; uah: string };

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(() => closeDb());

beforeEach(async () => {
  await truncateAll(db);
  await db.delete(exchangeRates);

  const [user] = await db
    .insert(users)
    .values({ email: "job@example.com", passwordHash: "x" })
    .returning();
  const base = { userId: user?.id ?? "", type: "cash" as const };

  const [usd] = await db
    .insert(wallets)
    .values({ ...base, name: "usd", currency: "USD" })
    .returning();
  const [uah] = await db
    .insert(wallets)
    .values({ ...base, name: "uah", currency: "UAH" })
    .returning();

  walletIds = { usd: usd?.id ?? "", uah: uah?.id ?? "" };
});

async function addTx(walletId: string, currency: string, occurredAt: string) {
  const [user] = await db.select().from(users);

  await db.insert(transactions).values({
    userId: user?.id ?? "",
    walletId,
    occurredAt: new Date(occurredAt),
    source: "manual",
    amount: "-5.00",
    currency,
    settlementAmount: "-5.00",
    settlementCurrency: currency,
  });
}

function build(nbu: ReturnType<typeof fakeNbu>) {
  const service = createRatesService({
    db,
    historical: nbu.provider,
    current: fakeMonobank().provider,
    cache: createRateCache(memoryRateStore().store, logger),
    logger,
    now: () => NOW,
  });

  return syncNbuRatesJob({ db, ratesService: service, now: () => NOW });
}

const run = (job: ReturnType<typeof build>) => job.run({}, { logger, jobId: "1", attempt: 1 });

describe("sync NBU rates job", () => {
  it("is scheduled hourly on the rates queue", () => {
    expect(syncNbuRatesSchedule).toMatchObject({
      jobName: SYNC_NBU_RATES_JOB,
      queue: "exchange-rates",
    });
  });

  it("stores the rates of days with foreign-currency transactions and links the transactions", async () => {
    await addTx(walletIds.usd, "USD", "2026-11-30T12:00:00Z");
    await addTx(walletIds.usd, "USD", "2026-11-29T12:00:00Z");
    await addTx(walletIds.uah, "UAH", "2026-11-28T12:00:00Z");

    const nbu = fakeNbu({
      "2026-11-30": [rate("USD", "41.25")],
      "2026-11-29": [rate("USD", "41")],
    });

    expect(await run(build(nbu))).toEqual({ linked: 2 });

    // Today, and the two transaction days; the UAH-only day is not fetched.
    expect(nbu.fetchRates.mock.calls.map((c) => c[0]).toSorted()).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-02",
    ]);

    const rows = await db
      .select({ rate: exchangeRates.rate, rateId: transactions.rateId, id: exchangeRates.id })
      .from(transactions)
      .leftJoin(exchangeRates, eq(exchangeRates.id, transactions.rateId));

    expect(
      rows
        .filter((r) => r.rate !== null)
        .map((r) => r.rate)
        .toSorted(),
    ).toEqual(["41.000000000000", "41.250000000000"]);
  });

  it("is idempotent: a second run fetches nothing for known days and links nothing new", async () => {
    await addTx(walletIds.usd, "USD", "2026-11-30T12:00:00Z");

    const nbu = fakeNbu({ "2026-11-30": [rate("USD", "41.25")] });
    const job = build(nbu);

    await run(job);

    nbu.fetchRates.mockClear();

    expect(await run(job)).toEqual({ linked: 0 });
    expect(nbu.fetchRates.mock.calls.map((c) => c[0])).toEqual(["2026-12-02"]);
    expect(await db.select().from(exchangeRates)).toHaveLength(1);
  });

  it("does the rest and then fails (so the queue retries) when the NBU is down", async () => {
    await addTx(walletIds.usd, "USD", "2026-11-30T12:00:00Z");

    const nbu = fakeNbu();

    nbu.state.down = true;

    await expect(run(build(nbu))).rejects.toThrow(/could not be fetched/);

    nbu.state.down = false;
    nbu.state.table["2026-11-30"] = [rate("USD", "41.25")];

    expect(await run(build(nbu))).toEqual({ linked: 1 });
  });

  it("ignores transactions in the future", async () => {
    await addTx(walletIds.usd, "USD", "2026-12-20T12:00:00Z");

    const nbu = fakeNbu();

    await run(build(nbu));

    expect(nbu.fetchRates.mock.calls.map((c) => c[0])).toEqual(["2026-12-02"]);
  });
});
