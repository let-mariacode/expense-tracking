import { sql } from "drizzle-orm";
import { types } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase } from "../../test/test-app.js";
import { NUMERIC_ARRAY_OID, NUMERIC_OID, pgPoolTypes, type Database } from "./client.js";

type TypeParserLookup = (oid: number, format?: "text" | "binary") => (value: string) => unknown;

// Importing client.js registers the NUMERIC parsers in pg's global registry,
// which is what Drizzle's node-postgres driver consults.
const globalParser = types.getTypeParser as TypeParserLookup;
const poolParser = pgPoolTypes.getTypeParser as TypeParserLookup;

const INT4_OID = 23;

describe("NUMERIC type parsers (node-postgres)", () => {
  it("returns NUMERIC text unchanged, as a string", () => {
    const parse = globalParser(NUMERIC_OID, "text");

    // More digits than a float64 can hold, and a value floats cannot represent.
    const values = ["0.10", "-999999999999.99", "12345678901234567890.123456789", "0.1"];

    for (const value of values) {
      const parsed: unknown = parse(value);

      expect(typeof parsed).toBe("string");
      expect(parsed).toBe(value);
    }
  });

  it("parses NUMERIC[] into strings instead of pg's default floats", () => {
    expect(
      globalParser(NUMERIC_ARRAY_OID, "text")("{1.10,NULL,-0.30,12345678901234567890.01}"),
    ).toEqual(["1.10", null, "-0.30", "12345678901234567890.01"]);
  });

  it("pool types refuse binary NUMERIC and delegate text to the global registry", () => {
    expect(() => poolParser(NUMERIC_OID, "binary")("x")).toThrow(/Binary NUMERIC/);
    expect(poolParser(NUMERIC_OID, "text")("0.1")).toBe("0.1");
    expect(poolParser(INT4_OID, "text")("42")).toBe(42);
  });
});

describe("NUMERIC through Drizzle (PGlite test database)", () => {
  let db: Database;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ db, close } = await createTestDatabase());
  });

  afterAll(() => close());

  it("returns NUMERIC columns as exact decimal strings", async () => {
    const result = (await db.execute(
      sql`SELECT 0.10::numeric(14, 2) AS amount, 12345678901234567890.123456789::numeric AS big`,
    )) as unknown as { rows: Record<string, unknown>[] };

    expect(result.rows[0]).toEqual({ amount: "0.10", big: "12345678901234567890.123456789" });
  });
});
