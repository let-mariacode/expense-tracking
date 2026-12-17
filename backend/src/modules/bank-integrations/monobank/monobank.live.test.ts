import { describe, expect, it } from "vitest";

import { createHttpMonobankClient } from "./http-client.js";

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
