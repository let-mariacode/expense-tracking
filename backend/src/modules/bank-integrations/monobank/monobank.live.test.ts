import { describe, expect, it } from "vitest";
import { createHttpMonobankClient } from "./http-client.js";

/**
 * Checks our schemas against the real Monobank. Skipped unless a personal
 * token is given:
 *
 *   MONOBANK_LIVE_TOKEN=... npx vitest run src/modules/bank-integrations/monobank/monobank.live.test.ts
 *
 * Read-only: one client-info and one statement request for the last 24 hours
 * of the first account. Nothing is printed or stored. Use your own token
 * (api.monobank.ua), and wait a minute before running it twice: the bank
 * answers 429 to a faster pace.
 */
const token = process.env.MONOBANK_LIVE_TOKEN;

describe.skipIf(!token)("Monobank Personal API, live", () => {
  const client = createHttpMonobankClient({ timeoutMs: 20_000 });

  it("answers client-info and statement in the shapes we parse", async () => {
    const info = await client.getClientInfo(token as string);

    expect(info.accounts.length).toBeGreaterThan(0);

    const now = new Date();
    const items = await client.getStatement(token as string, {
      accountId: info.accounts[0]?.id as string,
      from: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      to: now,
    });

    expect(Array.isArray(items)).toBe(true);
  }, 60_000);
});
