import { describe, expect, it, vi } from "vitest";

import { RateProviderError } from "../rates.types.js";

import { createMonobankProvider } from "./monobank.provider.js";
import { createNbuProvider } from "./nbu.provider.js";

const json = (body: unknown, status = 200) =>
  vi.fn<(url: string | URL | Request) => Promise<Response>>(
    async () => new Response(JSON.stringify(body), { status }),
  );

describe("NBU provider", () => {
  it("asks for the date in the NBU format and maps rates", async () => {
    const fetch = json([
      { r030: 840, txt: "Долар США", rate: 41.2512, cc: "USD", exchangedate: "30.11.2026" },
      { r030: 392, txt: "Єна", rate: 0.2654, cc: "JPY", exchangedate: "30.11.2026" },
    ]);

    const rates = await createNbuProvider({ fetch }).fetchRates("2026-11-30");

    expect(fetch.mock.calls[0]?.[0]).toBe(
      "https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=20261130&json",
    );

    expect(rates.map((r) => [r.currency, r.rate])).toEqual([
      ["USD", "41.2512"],
      ["JPY", "0.2654"],
    ]);

    expect(rates[0]?.effectiveAt.toISOString()).toBe("2026-11-30T00:00:00.000Z");
  });

  it("returns an empty list when nothing is published", async () => {
    expect(await createNbuProvider({ fetch: json([]) }).fetchRates("2030-01-01")).toEqual([]);
  });

  it("skips unsupported currencies, UAH, bad rates and duplicates", async () => {
    const fetch = json([
      { rate: 1, cc: "UAH", exchangedate: "30.11.2026" },
      { rate: 1.1, cc: "KWD", exchangedate: "30.11.2026" },
      { rate: 0, cc: "EUR", exchangedate: "30.11.2026" },
      { rate: 41, cc: "USD", exchangedate: "30.11.2026" },
      { rate: 42, cc: "USD", exchangedate: "30.11.2026" },
    ]);

    const rates = await createNbuProvider({ fetch }).fetchRates("2026-11-30");

    expect(rates.map((r) => [r.currency, r.rate])).toEqual([["USD", "41"]]);
  });

  it("fails with a provider error on HTTP errors, bad payloads and network errors", async () => {
    await expect(
      createNbuProvider({ fetch: json({}, 500) }).fetchRates("2026-11-30"),
    ).rejects.toThrow(RateProviderError);

    await expect(
      createNbuProvider({ fetch: json({ not: "an array" }) }).fetchRates("2026-11-30"),
    ).rejects.toThrow(/unexpected format/);

    const down = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });

    await expect(createNbuProvider({ fetch: down }).fetchRates("2026-11-30")).rejects.toThrow(
      RateProviderError,
    );
  });
});

describe("Monobank provider", () => {
  const date = 1796200000;

  it("uses the midpoint of buy and sell, or the cross rate, for pairs against UAH", async () => {
    const fetch = json([
      { currencyCodeA: 840, currencyCodeB: 980, date, rateBuy: 41.2, rateSell: 41.6 },
      { currencyCodeA: 826, currencyCodeB: 980, date, rateCross: 52.5 },
      { currencyCodeA: 978, currencyCodeB: 840, date, rateBuy: 1.1, rateSell: 1.2 },
      { currencyCodeA: 999, currencyCodeB: 980, date, rateCross: 1 },
    ]);

    const rates = await createMonobankProvider({ fetch }).fetchCurrentRates();

    expect(rates.map((r) => [r.currency, r.rate])).toEqual([
      ["USD", "41.4"],
      ["GBP", "52.5"],
    ]);

    expect(rates[0]?.effectiveAt.toISOString()).toBe(new Date(date * 1000).toISOString());
  });

  it("prefers buy/sell over the cross rate and falls back to the cross rate for one-sided pairs", async () => {
    const fetch = json([
      { currencyCodeA: 840, currencyCodeB: 980, date, rateBuy: 41, rateSell: 42, rateCross: 99 },
      { currencyCodeA: 978, currencyCodeB: 980, date, rateBuy: 45, rateCross: 46 },
      { currencyCodeA: 826, currencyCodeB: 980, date, rateSell: 53 },
    ]);

    const rates = await createMonobankProvider({ fetch }).fetchCurrentRates();

    expect(rates.map((r) => [r.currency, r.rate])).toEqual([
      ["USD", "41.5"],
      ["EUR", "46"],
    ]);
  });

  it("treats 429 and malformed answers as provider errors", async () => {
    await expect(
      createMonobankProvider({
        fetch: json({ errorDescription: "Too many requests" }, 429),
      }).fetchCurrentRates(),
    ).rejects.toThrow(RateProviderError);

    await expect(
      createMonobankProvider({ fetch: json([{ currencyCodeA: "x" }]) }).fetchCurrentRates(),
    ).rejects.toThrow(/unexpected format/);
  });
});
