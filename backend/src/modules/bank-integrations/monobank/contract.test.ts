import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { clientInfoSchema, statementSchema } from "./client.js";
import { createHttpMonobankClient } from "./http-client.js";
import { toDetails, toTransaction } from "./mapping.js";

const docs = JSON.parse(
  readFileSync(
    new URL("../../../test/fixtures/monobank-personal-docs.json", import.meta.url),
    "utf8",
  ),
) as { clientInfo: unknown; statement: unknown };

// These are the sample bodies of the Monobank documentation (v250818), not
// answers of a real account: they prove the schemas accept the documented
// shapes. monobank.live.test.ts checks the real ones when a token is given.
describe("Monobank Personal API, documented shapes", () => {
  it("accepts client-info with its webhook, accounts, jars and extra fields", () => {
    const info = clientInfoSchema.parse(docs.clientInfo);

    expect(info.webHookUrl).toBe("https://example.com/some_random_data_for_security");
    expect(info.accounts).toMatchObject([
      { id: "kKGVoZuHWzqVoZuH", currencyCode: 980, balance: 10_000_000, creditLimit: 10_000_000 },
    ]);
  });

  it("accepts a statement item and maps it, with the details the bank gives", () => {
    const [item] = statementSchema.parse(docs.statement);

    expect(toTransaction(item!, "UAH")).toMatchObject({
      amount: "-950.00",
      currency: "UAH",
      settlementAmount: "-950.00",
      providerTransactionId: "ZuHWzqkKGVo=",
    });
    expect(toDetails(item!, "UAH")).toEqual({
      originalMcc: "7997",
      counterpartyName: "ТОВАРИСТВО З ОБМЕЖЕНОЮ ВІДПОВІДАЛЬНІСТЮ «ВОРОНА»",
      counterpartyTaxId: "3096889974",
      bankComment: "За каву",
      cashbackAmount: "190.00",
      commissionAmount: null,
    });
  });

  it("calls the documented paths with the token header, and reads the answers", async () => {
    const calls: { url: string; token: string | null; method: string }[] = [];

    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({
        url,
        token: new Headers(init.headers).get("X-Token"),
        method: init.method ?? "GET",
      });

      return new Response(
        JSON.stringify(url.includes("client-info") ? docs.clientInfo : docs.statement),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    const client = createHttpMonobankClient({ fetch: fetcher });

    await client.getClientInfo("t");
    await client.getStatement("t", {
      accountId: "kKGVoZuHWzqVoZuH",
      from: new Date(1546304461 * 1000),
      to: new Date(1546306461 * 1000),
    });

    expect(calls).toEqual([
      { url: "https://api.monobank.ua/personal/client-info", token: "t", method: "GET" },
      {
        url: "https://api.monobank.ua/personal/statement/kKGVoZuHWzqVoZuH/1546304461/1546306461",
        token: "t",
        method: "GET",
      },
    ]);
  });
});
