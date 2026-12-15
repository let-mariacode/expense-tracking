import { pino } from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "../../infrastructure/database/client.js";
import { exchangeRates } from "../../infrastructure/database/schema/index.js";
import { fakeMonobank, fakeNbu, memoryRateStore, rate } from "../../test/rates.js";
import { createTestDatabase } from "../../test/test-app.js";
import { createRateCache } from "./rate-cache.js";
import { createRatesService } from "./rates.service.js";

const logger = pino({ level: "silent" });

let db: Database;
let closeDb: () => Promise<void>;

beforeAll(async () => {
  ({ db, close: closeDb } = await createTestDatabase());
});

afterAll(() => closeDb());

beforeEach(async () => {
  await db.delete(exchangeRates);
});

const DAY = "2026-11-30";

function setup(
  options: { nbu?: Parameters<typeof fakeNbu>[0]; mono?: Parameters<typeof fakeMonobank>[0] } = {},
) {
  const nbu = fakeNbu(options.nbu);
  const mono = fakeMonobank(options.mono);
  const memory = memoryRateStore();
  let now = new Date("2026-12-02T10:00:00Z");

  const service = createRatesService({
    db,
    historical: nbu.provider,
    current: mono.provider,
    cache: createRateCache(memory.store, logger),
    logger,
    now: () => now,
  });

  return { service, nbu, mono, memory, setNow: (value: Date) => (now = value) };
}

describe("historical rates", () => {
  it("fetches a day once, stores every currency of it and serves later calls from the database", async () => {
    const { service, nbu } = setup({ nbu: { [DAY]: [rate("USD", "41.25"), rate("EUR", "45")] } });

    const first = await service.getHistorical(DAY, ["USD"]);

    expect(first.get("USD")).toMatchObject({
      ok: true,
      value: { rate: "41.25", provider: "nbu", date: DAY },
    });

    // EUR came with the same day's answer: no second call.
    const second = await service.getHistorical(DAY, ["USD", "EUR"]);

    expect(second.get("EUR")).toMatchObject({ ok: true, value: { rate: "45" } });
    expect(nbu.fetchRates).toHaveBeenCalledTimes(1);

    expect(await db.select().from(exchangeRates)).toHaveLength(2);
  });

  it("keeps a stored rate when the NBU later fails or answers differently", async () => {
    const { service, nbu } = setup({ nbu: { [DAY]: [rate("USD", "41.25")] } });

    await service.getHistorical(DAY, ["USD"]);

    nbu.state.down = true;
    nbu.state.table[DAY] = [rate("USD", "99")];

    expect((await service.getHistorical(DAY, ["USD"])).get("USD")).toMatchObject({
      ok: true,
      value: { rate: "41.25" },
    });
  });

  it("marks a day the NBU publishes nothing for as not_published, and does not store that", async () => {
    const { service, nbu } = setup();

    expect((await service.getHistorical("2030-01-01", ["USD"])).get("USD")).toEqual({
      ok: false,
      reason: "not_published",
    });

    // Asked again later, it asks the NBU again.
    await service.getHistorical("2030-01-01", ["USD"]);

    expect(nbu.fetchRates).toHaveBeenCalledTimes(2);
  });

  it("marks a currency missing from a published day as not_published", async () => {
    const { service } = setup({ nbu: { [DAY]: [rate("USD", "41.25")] } });

    expect((await service.getHistorical(DAY, ["USD", "PLN"])).get("PLN")).toEqual({
      ok: false,
      reason: "not_published",
    });
  });

  it("reports provider_unavailable when the NBU is down and nothing is stored", async () => {
    const { service, nbu } = setup({ nbu: { [DAY]: [rate("USD", "41.25")] } });

    nbu.state.down = true;

    expect((await service.getHistorical(DAY, ["USD"])).get("USD")).toEqual({
      ok: false,
      reason: "provider_unavailable",
    });
  });

  it("never uses another day's rate", async () => {
    const { service } = setup({ nbu: { "2026-11-29": [rate("USD", "41")] } });

    await service.getHistorical("2026-11-29", ["USD"]);

    expect((await service.getHistorical(DAY, ["USD"])).get("USD")).toMatchObject({ ok: false });
  });
});

const tx = (id: string, iso: string, amount: string, currency: string) => ({
  id,
  occurredAt: new Date(iso),
  amount,
  currency,
});

describe("sharp rate moves", () => {
  it("stores the rate and logs a warning when it jumps against a stored day", async () => {
    const warnings: { fields: Record<string, unknown>; message: string }[] = [];
    const nbu = fakeNbu({
      "2026-11-29": [rate("USD", "41", "2026-11-29")],
      "2026-11-30": [rate("USD", "60", "2026-11-30")],
    });

    const service = createRatesService({
      db,
      historical: nbu.provider,
      current: fakeMonobank().provider,
      cache: createRateCache(memoryRateStore().store, logger),
      logger: { warn: (fields, message) => warnings.push({ fields: fields as never, message }) },
    });

    await service.ensureDay("2026-11-29");
    await service.ensureDay("2026-11-30");

    expect(warnings).toMatchObject([
      { message: "NBU rate moved sharply against a stored day", fields: { date: "2026-11-30" } },
    ]);

    // Refusing a true rate would leave the day without one: it is stored.
    const stored = await service.getHistorical("2026-11-30", ["USD"]);

    expect(stored.get("USD")).toMatchObject({ ok: true, value: { rate: "60" } });
  });
});

describe("conversion at transaction dates", () => {
  it("converts across currencies through UAH with both legs from the transaction's day", async () => {
    const { service } = setup({
      nbu: {
        [DAY]: [rate("USD", "41.25"), rate("EUR", "45")],
        "2026-12-01": [rate("USD", "50"), rate("EUR", "60")],
      },
    });

    const result = await service.convertAtTransactionDates(
      [
        tx("a", "2026-11-30T12:00:00Z", "100.00", "EUR"),
        tx("b", "2026-12-01T12:00:00Z", "100.00", "EUR"),
        tx("c", "2026-11-30T12:00:00Z", "100.00", "UAH"),
        tx("d", "2026-11-30T12:00:00Z", "10.00", "USD"),
      ],
      "USD",
    );

    expect(result.get("a")).toEqual({
      status: "ok",
      amount: "109.09",
      currency: "USD",
      rate: "1.090909090909",
      rateDate: DAY,
    });
    expect(result.get("b")).toMatchObject({
      status: "ok",
      amount: "120.00",
      rateDate: "2026-12-01",
    });
    expect(result.get("c")).toMatchObject({ status: "ok", amount: "2.42" });
    expect(result.get("d")).toEqual({
      status: "ok",
      amount: "10.00",
      currency: "USD",
      rate: "1",
      rateDate: null,
    });
  });

  it("uses the Kyiv calendar day, not the UTC day", async () => {
    const { service } = setup({
      nbu: { [DAY]: [rate("USD", "41")], "2026-12-01": [rate("USD", "50")] },
    });

    // 23:30 UTC on 30 Nov is 01:30 on 1 Dec in Kyiv (UTC+2).
    const result = await service.convertAtTransactionDates(
      [tx("a", "2026-11-30T23:30:00Z", "1.00", "USD")],
      "UAH",
    );

    expect(result.get("a")).toMatchObject({ amount: "50.00", rateDate: "2026-12-01" });
  });

  it("gives the rate_unavailable marker instead of any substitute", async () => {
    const { service, nbu } = setup({ nbu: { [DAY]: [rate("USD", "41.25")] } });

    const result = await service.convertAtTransactionDates(
      [
        tx("a", "2026-11-30T12:00:00Z", "10.00", "PLN"),
        tx("b", "2026-11-28T12:00:00Z", "10.00", "USD"),
      ],
      "UAH",
    );

    expect(result.get("a")).toEqual({
      status: "rate_unavailable",
      currency: "UAH",
      reason: "not_published",
      missingCurrencies: ["PLN"],
    });
    expect(result.get("b")).toMatchObject({
      status: "rate_unavailable",
      missingCurrencies: ["USD"],
    });

    nbu.state.down = true;

    const down = await service.convertAtTransactionDates(
      [tx("c", "2026-11-27T12:00:00Z", "1.00", "USD")],
      "UAH",
    );

    expect(down.get("c")).toMatchObject({
      status: "rate_unavailable",
      reason: "provider_unavailable",
    });
  });
});

describe("converting a range of days", () => {
  it("reads the stored days with one query, however many there are", async () => {
    const days = ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", DAY];
    const { service, nbu } = setup({
      nbu: Object.fromEntries(days.map((day) => [day, [rate("USD", "40", day)]])),
    });

    for (const day of days) await service.ensureDay(day);

    nbu.fetchRates.mockClear();

    const select = vi.spyOn(db, "select");

    const result = await service.convertAtTransactionDates(
      days.map((day) => tx(day, `${day}T12:00:00Z`, "2.00", "USD")),
      "UAH",
    );

    expect(select).toHaveBeenCalledTimes(1);
    expect(nbu.fetchRates).not.toHaveBeenCalled();

    for (const day of days) {
      expect(result.get(day)).toMatchObject({ status: "ok", amount: "80.00", rateDate: day });
    }

    select.mockRestore();
  });

  it("fetches only the days that have nothing stored, each at its own rate", async () => {
    const { service, nbu } = setup({
      nbu: { "2026-11-29": [rate("USD", "40", "2026-11-29")], [DAY]: [rate("USD", "41")] },
    });

    await service.ensureDay("2026-11-29");

    nbu.fetchRates.mockClear();

    const result = await service.convertAtTransactionDates(
      [
        tx("stored", "2026-11-29T12:00:00Z", "1.00", "USD"),
        // The day is stored, but without this currency: no rate, and no new fetch.
        tx("absent", "2026-11-29T12:00:00Z", "1.00", "PLN"),
        tx("fetched", "2026-11-30T12:00:00Z", "1.00", "USD"),
      ],
      "UAH",
    );

    expect(result.get("stored")).toMatchObject({ amount: "40.00" });
    expect(result.get("absent")).toMatchObject({
      status: "rate_unavailable",
      reason: "not_published",
    });
    expect(result.get("fetched")).toMatchObject({ amount: "41.00", rateDate: DAY });
    expect(nbu.fetchRates.mock.calls).toEqual([[DAY]]);
  });
});

describe("live rates", () => {
  const MONO = [rate("USD", "41.4", "2026-12-02"), rate("EUR", "48", "2026-12-02")];

  it("fetches Monobank once and then serves the cache for the 15 minutes", async () => {
    const { service, mono } = setup({ mono: MONO });

    const first = await service.getLive(["USD"]);

    expect(first.rates[0]).toMatchObject({
      currency: "USD",
      rate: "41.4",
      provider: "monobank",
      stale: false,
    });

    await service.getLive(["USD", "EUR"]);

    expect(mono.fetchCurrentRates).toHaveBeenCalledTimes(1);
  });

  it("falls back to the NBU's rates of today when Monobank is down", async () => {
    const { service, mono } = setup({ nbu: { "2026-12-02": [rate("USD", "41.3", "2026-12-02")] } });

    mono.state.down = true;

    const live = await service.getLive(["USD"]);

    expect(live.rates[0]).toMatchObject({ rate: "41.3", provider: "nbu", stale: false });
  });

  it("falls back to the last known rate, marked stale with its timestamp, when both are down", async () => {
    const { service, mono, nbu, memory } = setup({ mono: MONO });

    await service.getLive(["USD"]);

    // The fresh entries expire after 15 minutes; the last known one stays.
    for (const key of memory.data.keys()) if (key.includes(":fresh:")) memory.data.delete(key);

    mono.state.down = true;
    nbu.state.down = true;

    const live = await service.getLive(["USD"]);

    expect(live.rates[0]).toMatchObject({
      rate: "41.4",
      provider: "monobank",
      stale: true,
      fetchedAt: "2026-12-02T10:00:00.000Z",
    });

    expect(live.unavailable).toEqual([]);
  });

  it("serves a recent Monobank rate marked stale before turning to the NBU", async () => {
    const { service, mono, nbu, memory, setNow } = setup({
      mono: MONO,
      nbu: { "2026-12-02": [rate("USD", "41.3", "2026-12-02")] },
    });

    await service.getLive(["USD"]);

    for (const key of memory.data.keys()) if (key.includes(":fresh:")) memory.data.delete(key);

    mono.state.down = true;
    setNow(new Date("2026-12-02T10:30:00Z"));

    const live = await service.getLive(["USD"]);

    expect(live.rates[0]).toMatchObject({
      rate: "41.4",
      provider: "monobank",
      stale: true,
      fetchedAt: "2026-12-02T10:00:00.000Z",
    });
    expect(nbu.fetchRates).not.toHaveBeenCalled();
  });

  it("turns to the NBU when the last Monobank rate is older than two hours", async () => {
    const { service, mono, memory, setNow } = setup({
      mono: MONO,
      nbu: { "2026-12-02": [rate("USD", "41.3", "2026-12-02")] },
    });

    await service.getLive(["USD"]);

    for (const key of memory.data.keys()) if (key.includes(":fresh:")) memory.data.delete(key);

    mono.state.down = true;
    setNow(new Date("2026-12-02T12:30:00Z"));

    expect((await service.getLive(["USD"])).rates[0]).toMatchObject({
      rate: "41.3",
      provider: "nbu",
      stale: false,
    });
  });

  it("does not ask Monobank again for a minute after it failed", async () => {
    const { service, mono, setNow } = setup({
      nbu: { "2026-12-02": [rate("USD", "41.3", "2026-12-02")] },
    });

    mono.state.down = true;

    await service.getLive(["USD"]);
    await service.getLive(["USD"]);
    expect(mono.fetchCurrentRates).toHaveBeenCalledTimes(1);

    setNow(new Date("2026-12-02T10:01:01Z"));
    mono.state.down = false;
    mono.state.rates = MONO;

    expect((await service.getLive(["USD"])).rates[0]).toMatchObject({ provider: "monobank" });
    expect(mono.fetchCurrentRates).toHaveBeenCalledTimes(2);
  });

  it("reports unavailable instead of inventing a rate", async () => {
    const { service, mono, nbu, setNow } = setup();

    mono.state.down = true;
    nbu.state.down = true;

    expect((await service.getLive(["USD"])).unavailable).toEqual([
      { currency: "USD", reason: "provider_unavailable" },
    ]);

    mono.state.down = false;
    nbu.state.down = false;
    // Past the minute Monobank is left alone after a failure.
    setNow(new Date("2026-12-02T10:02:00Z"));

    expect((await service.getLive(["USD"])).unavailable).toEqual([
      { currency: "USD", reason: "not_published" },
    ]);
  });

  it("shares one Monobank call between concurrent requests", async () => {
    const { service, mono } = setup({ mono: MONO });

    await Promise.all([
      service.getLive(["USD"]),
      service.getLive(["EUR"]),
      service.getLive(["USD"]),
    ]);

    expect(mono.fetchCurrentRates).toHaveBeenCalledTimes(1);
  });

  it("converts balances at current rates and reports the providers and age", async () => {
    const { service } = setup({ mono: MONO });

    const result = await service.convertAtCurrentRates(
      [{ id: "w", amount: "100.00", currency: "EUR" }],
      "USD",
    );

    expect(result.get("w")).toEqual({
      status: "ok",
      amount: "115.94",
      currency: "USD",
      rate: "1.159420289855",
      providers: ["monobank"],
      asOf: "2026-12-02T10:00:00.000Z",
      stale: false,
    });
  });
});
