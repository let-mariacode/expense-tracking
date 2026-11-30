import { eq, sql } from "drizzle-orm";
import { integer, numeric, pgTable } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_DATABASE_URL } from "../../test/integration/env.js";
import { createDatabase, type DatabaseConnection } from "./client.js";

type Rows = { rows: Record<string, unknown>[] };

/** Created and dropped by this test only; not part of the schema. */
const numericProbe = pgTable("numeric_probe", {
  id: integer("id").primaryKey(),
  amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
  amounts: numeric("amounts", { precision: 14, scale: 2 }).array().notNull(),
});

describe("NUMERIC on the real PostgreSQL (node-postgres)", () => {
  let connection: DatabaseConnection;

  beforeAll(async () => {
    connection = createDatabase(TEST_DATABASE_URL);

    await connection.db.execute(sql`
      CREATE TABLE IF NOT EXISTS numeric_probe (
        id integer PRIMARY KEY,
        amount numeric(14, 2) NOT NULL,
        amounts numeric(14, 2)[] NOT NULL
      )
    `);
  });

  afterAll(async () => {
    await connection.db.execute(sql`DROP TABLE IF EXISTS numeric_probe`);
    await connection.close();
  });

  it("round-trips typed Drizzle numeric columns as exact strings", async () => {
    await connection.db.insert(numericProbe).values({
      id: 1,
      amount: "-999999999999.99",
      amounts: ["0.10", "999999999999.99", "-0.30"],
    });

    const [row] = await connection.db.select().from(numericProbe).where(eq(numericProbe.id, 1));

    expect(row).toEqual({
      id: 1,
      amount: "-999999999999.99",
      amounts: ["0.10", "999999999999.99", "-0.30"],
    });
  });

  it("returns raw NUMERIC as a string and raw NUMERIC[] as text through db.execute", async () => {
    // Drizzle passes NUMERIC[] through as the array literal; it is never a float.
    const result = (await connection.db.execute(sql`
      SELECT
        0.10::numeric(14, 2) AS amount,
        12345678901234567890.123456789::numeric AS big,
        ARRAY[1.10, -0.30, 12345678901234567890.01]::numeric[] AS list
    `)) as unknown as Rows;

    expect(result.rows[0]).toEqual({
      amount: "0.10",
      big: "12345678901234567890.123456789",
      list: "{1.10,-0.30,12345678901234567890.01}",
    });
  });

  it("returns NUMERIC[] as strings from a plain pg pool too", async () => {
    // Without the registered parser, pg would return [12345678901234567000].
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });

    try {
      const result = await pool.query("SELECT ARRAY[12345678901234567890.01]::numeric[] AS list");

      expect(result.rows[0].list).toEqual(["12345678901234567890.01"]);
    } finally {
      await pool.end();
    }
  });
});
