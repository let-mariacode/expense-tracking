import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDatabase, type DatabaseConnection } from "../../infrastructure/database/client.js";
import { transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { TEST_DATABASE_URL } from "../../test/integration/env.js";
import { excelSerial, privatRow, privatXlsx } from "../../test/statement-fixtures.js";
import { createTestApp, truncateAll } from "../../test/test-app.js";
import { processImport } from "./imports.processor.js";

const silent = { info() {}, warn() {}, error() {} };

interface Import {
  id: string;
  status: string;
  total_rows: number;
  imported_count: number;
  duplicates_skipped: number;
}

/**
 * PGlite has a single connection, so concurrent imports only run one after the
 * other there. These tests use a real connection pool, so the imports really
 * race on the unique indexes.
 */
describe("concurrent statement imports (real PostgreSQL)", () => {
  let connection: DatabaseConnection;
  let app: FastifyInstance;
  let client: TestClient;
  let walletId: string;
  let queued: string[];

  beforeAll(async () => {
    connection = createDatabase(TEST_DATABASE_URL);

    app = await createTestApp(
      connection.db,
      {},
      { enqueueImport: async (id) => void queued.push(id) },
    );
  });

  afterAll(async () => {
    await app.close();
    await connection.close();
  });

  beforeEach(async () => {
    await truncateAll(connection.db);

    queued = [];
    client = await registerClient(app, "race@example.com");

    const res = await client.post("/wallets", { name: "Card", type: "bank_card", currency: "UAH" });

    walletId = res.json<{ id: string }>().id;
  });

  const rows = (order: number[]) =>
    order.map((index) =>
      privatRow(excelSerial(2026, 11, 3, 10, index % 60, 0), `Shop ${index}`, -(index + 1)),
    );

  async function stage(order: number[]): Promise<string> {
    const res = await client.upload(
      "/transactions/import",
      { wallet_id: walletId, bank_format: "privatbank" },
      {
        name: "s.xlsx",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content: privatXlsx(rows(order)),
      },
    );

    expect(res.statusCode).toBe(202);

    return res.json<Import>().id;
  }

  const result = async (id: string) => (await client.get(`/imports/${id}`)).json<Import>();

  it("imports each transaction once when the same statement is imported many times at once", async () => {
    const ids = await Promise.all(
      Array.from({ length: 6 }, () => stage(Array.from({ length: 60 }, (_, i) => i))),
    );

    await Promise.all(ids.map((id) => processImport(connection.db, id, silent)));

    const results = await Promise.all(ids.map(result));

    expect(results.every((item) => item.status === "completed" && item.total_rows === 60)).toBe(
      true,
    );
    expect(results.reduce((sum, item) => sum + item.imported_count, 0)).toBe(60);
    expect(results.reduce((sum, item) => sum + item.duplicates_skipped, 0)).toBe(60 * 5);

    expect((await connection.db.select().from(transactions)).length).toBe(60);
  });

  it("does not deadlock when overlapping statements list the same rows in opposite orders", async () => {
    const forward = Array.from({ length: 50 }, (_, i) => i);
    const backward = [...forward].reverse();
    const middle = [...forward.slice(25), ...forward.slice(0, 25)];

    const ids = await Promise.all([
      stage(forward),
      stage(backward),
      stage(middle),
      stage(backward),
      stage(forward),
    ]);

    await Promise.all(ids.map((id) => processImport(connection.db, id, silent)));

    const results = await Promise.all(ids.map(result));

    expect(results.every((item) => item.status === "completed")).toBe(true);
    expect(results.reduce((sum, item) => sum + item.imported_count, 0)).toBe(50);
    expect((await connection.db.select().from(transactions)).length).toBe(50);
  });

  it("keeps identical purchases apart even when racing", async () => {
    const same = [3, 3, 3, 4, 4];

    const ids = await Promise.all([stage(same), stage(same)]);

    await Promise.all(ids.map((id) => processImport(connection.db, id, silent)));

    const results = await Promise.all(ids.map(result));

    expect(results.reduce((sum, item) => sum + item.imported_count, 0)).toBe(5);
    expect((await connection.db.select().from(transactions)).length).toBe(5);
  });
});
