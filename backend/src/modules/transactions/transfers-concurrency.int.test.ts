import { isNotNull } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseConnection } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { TEST_DATABASE_URL } from "../../test/integration/env.js";
import { createTestApp, truncateAll } from "../../test/test-app.js";

/**
 * PGlite has a single connection, so the row locks of transfers only run
 * serially there. These tests use a real pool so requests really race.
 */
describe("transfers under concurrency (real PostgreSQL)", () => {
  let connection: DatabaseConnection;
  let app: FastifyInstance;
  let client: TestClient;
  let wallets: string[];

  beforeAll(async () => {
    connection = createDatabase(TEST_DATABASE_URL);
    app = await createTestApp(connection.db);
  });

  afterAll(async () => {
    await app.close();
    await connection.close();
  });

  beforeEach(async () => {
    await truncateAll(connection.db);

    client = await registerClient(app, "race@example.com");
    wallets = [];

    for (const name of ["Card", "Cash", "Savings"]) {
      const res = await client.post("/wallets", { name, type: "cash", currency: "UAH" });

      wallets.push(res.json<{ id: string }>().id);
    }
  });

  async function add(wallet: number, amount: string): Promise<string> {
    const res = await client.post("/transactions/quick", {
      wallet_id: wallets[wallet],
      amount,
      description: "race",
    });

    expect(res.statusCode).toBe(201);

    return res.json<{ id: string }>().id;
  }

  const link = (id: string, other: string) =>
    client.put(`/transactions/${id}/transfer`, { transfer_transaction_id: other });

  const unmark = (id: string) => client.delete(`/transactions/${id}/transfer`);

  /** Every link points both ways. (At most one per transaction is a unique index.) */
  async function expectSymmetricLinks() {
    const linked = await connection.db
      .select()
      .from(transactions)
      .where(isNotNull(transactions.transferTransactionId));

    const links = new Map(linked.map((row) => [row.id, row.transferTransactionId]));

    for (const [id, other] of links) expect(links.get(other as string)).toBe(id);
  }

  it("links at most one pair when many requests compete", async () => {
    for (let round = 0; round < 5; round++) {
      const out = await add(0, "-10");
      const first = await add(1, "10");
      const second = await add(2, "10");

      const results = await Promise.all(
        Array.from({ length: 5 }, () => [
          link(out, first),
          link(second, out),
          link(first, out),
          link(first, second),
        ]).flat(),
      );

      for (const res of results) expect([200, 400, 409]).toContain(res.statusCode);

      await expectSymmetricLinks();
    }
  });

  it("unmarks from both sides at once without deadlocking", async () => {
    for (let round = 0; round < 10; round++) {
      const out = await add(0, "-10");
      const into = await add(1, "10");

      expect((await link(out, into)).statusCode).toBe(200);

      const results = await Promise.all([unmark(out), unmark(into)]);

      expect(results.map((res) => res.statusCode)).toEqual([200, 200]);

      await expectSymmetricLinks();
    }
  });

  it("survives linking, unmarking, editing and deleting the same rows at once", async () => {
    for (let round = 0; round < 10; round++) {
      const out = await add(0, "-10");
      const into = await add(1, "10");
      const other = await add(2, "10");

      await link(out, into);

      const results = await Promise.all([
        ...Array.from({ length: 4 }, () => [
          link(out, into),
          link(other, out),
          unmark(out),
          unmark(into),
        ]).flat(),
        client.patch(`/transactions/${out}`, { description: "edited" }),
        client.patch(`/transactions/${into}`, { description: "edited" }),
        client.delete(`/transactions/${into}`),
      ]);

      // 404: the deleted side. 409: already part of another transfer.
      for (const res of results) expect([200, 204, 404, 409]).toContain(res.statusCode);

      await expectSymmetricLinks();
    }
  });
});
