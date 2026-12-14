import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMonobankProvider } from "./monobank.provider.js";
import { createNbuProvider } from "./nbu.provider.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../../../test/fixtures/${name}`, import.meta.url), "utf8");

const answering = (body: string) =>
  (async () => new Response(body, { status: 200 })) as unknown as typeof fetch;

describe("NBU contract (recorded 2026-12-14)", () => {
  const provider = createNbuProvider({ fetch: answering(fixture("nbu-exchange-2026-12-10.json")) });

  it("reads the official rate of every supported currency, to the digit", async () => {
    const rates = new Map((await provider.fetchRates("2026-12-10")).map((r) => [r.currency, r]));

    expect(rates.get("USD")).toMatchObject({ rate: "45.153" });
    expect(rates.get("EUR")).toMatchObject({ rate: "49.0733" });
    expect(rates.get("PLN")).toMatchObject({ rate: "11.0271" });
    expect(rates.get("GBP")).toMatchObject({ rate: "58.8294" });
    expect(rates.get("USD")?.effectiveAt.toISOString()).toBe("2026-12-10T00:00:00.000Z");
  });

  it("skips metals and the SDR, and never returns UAH", async () => {
    const codes = (await provider.fetchRates("2026-12-10")).map((r) => r.currency);

    for (const code of ["XAU", "XAG", "XPT", "XPD", "XDR", "UAH"]) {
      expect(codes).not.toContain(code);
    }
  });

  it("returns only positive decimal strings without exponents", async () => {
    for (const { rate } of await provider.fetchRates("2026-12-10")) {
      expect(rate).toMatch(/^\d+(\.\d+)?$/);
      expect(Number(rate)).toBeGreaterThan(0);
    }
  });
});

describe("Monobank /bank/currency contract (recorded 2026-12-14)", () => {
  const provider = createMonobankProvider({
    fetch: answering(fixture("monobank-currency-2026-12-14.json")),
  });

  it("values a buy/sell pair at the midpoint, without rounding", async () => {
    const usd = (await provider.fetchCurrentRates()).find((r) => r.currency === "USD");

    expect(usd?.rate).toBe("45.3601");
    expect(usd?.effectiveAt.toISOString()).toBe("2026-12-14T09:06:13.000Z");
  });

  it("uses the cross rate of pairs that have no buy and sell rates", async () => {
    const rates = new Map((await provider.fetchCurrentRates()).map((r) => [r.currency, r.rate]));

    expect(rates.get("GBP")).toBe("59.1231");
    expect(rates.get("PLN")).toBe("11.0558");
  });

  it("ignores pairs that are not quoted against UAH", async () => {
    const rates = await provider.fetchCurrentRates();

    // EUR/USD is in the answer; only the EUR/UAH rate may come out.
    expect(rates.filter((r) => r.currency === "EUR")).toHaveLength(1);
    expect(rates.find((r) => r.currency === "EUR")?.rate).toBe("49.0005");
  });
});
