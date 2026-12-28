import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "../../infrastructure/database/client.js";
import { importRows, imports, transactions } from "../../infrastructure/database/schema/index.js";
import { registerClient, type TestClient } from "../../test/api-client.js";
import { buildPdf } from "../../test/pdf-writer.js";
import {
  excelSerial,
  privatRow,
  privatXlsx,
  revolutCsv,
  revolutLine,
  wiseCsv,
  wiseLine,
} from "../../test/statement-fixtures.js";
import { createTestApp, createTestDatabase, truncateAll } from "../../test/test-app.js";
import { buildXlsx } from "../../test/xlsx-writer.js";

import { importRetentionJob, RAW_DATA_RETENTION_DAYS } from "./imports.job.js";
import { processImport } from "./imports.processor.js";

interface Import {
  id: string;
  status: string;
  error: { code: string; message: string } | null;
  total_rows: number;
  imported_count: number;
  duplicates_skipped: number;
  skipped_count: number;
  error_count: number;
  errors?: { row_number: number; code: string; message: string }[];
  errors_truncated?: boolean;
}

const silent = { info() {}, warn() {}, error() {} };

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

let db: Database;
let closeDb: () => Promise<void>;
let app: FastifyInstance;
let alice: TestClient;
let bob: TestClient;
let queued: string[];

let failQueue = false;

beforeAll(async () => {
  const database = await createTestDatabase();

  db = database.db;
  closeDb = database.close;

  app = await createTestApp(
    db,
    {},
    {
      enqueueImport: async (id) => {
        if (failQueue) throw new Error("redis is down");

        queued.push(id);
      },
    },
  );
});

afterAll(async () => {
  await app.close();
  await closeDb();
});

beforeEach(async () => {
  await truncateAll(db);

  queued = [];
  failQueue = false;
  alice = await registerClient(app, "alice@example.com");
  bob = await registerClient(app, "bob@example.com");
});

async function drain(): Promise<void> {
  for (const id of queued.splice(0)) await processImport(db, id, silent);
}

async function wallet(client: TestClient, currency = "UAH"): Promise<string> {
  const res = await client.post("/wallets", {
    name: `Card ${currency}`,
    type: "bank_card",
    currency,
  });

  expect(res.statusCode).toBe(201);

  return res.json<{ id: string }>().id;
}

async function upload(
  client: TestClient,
  walletId: string,
  file: { name: string; type: string; content: Buffer },
  fields: Record<string, string> = { bank_format: "privatbank" },
) {
  return client.upload("/transactions/import", { wallet_id: walletId, ...fields }, file);
}

async function importFile(
  client: TestClient,
  walletId: string,
  file: { name: string; type: string; content: Buffer },
  fields?: Record<string, string>,
): Promise<Import> {
  const res = await upload(client, walletId, file, fields);

  expect(res.statusCode).toBe(202);

  await drain();

  const finished = await client.get(`/imports/${res.json<Import>().id}`);

  expect(finished.statusCode).toBe(200);

  return finished.json<Import>();
}

const xlsxFile = (content: Buffer, name = "statement.xlsx") => ({ name, type: XLSX_TYPE, content });

const PURCHASE = (minute: number, description: string, amount: number) =>
  privatRow(excelSerial(2026, 11, 3, 10, minute, 0), description, amount);

const november = () =>
  privatXlsx([
    PURCHASE(0, "Покупка: АТБ", -125.5),
    PURCHASE(5, "Покупка: Сільпо", -80),
    privatRow(excelSerial(2026, 11, 4, 9, 0), "Зарплата", 30000),
  ]);

describe("POST /transactions/import", () => {
  it("tells the user when the import is done", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const res = await alice.get("/notifications");

    expect(res.json()).toMatchObject({
      notifications: [
        {
          kind: "import_finished",
          params: { filename: "statement.xlsx", imported: 3, duplicates: 0, errors: 0 },
          read: false,
        },
      ],
    });
  });

  it("accepts the upload as pending and imports it in the background", async () => {
    const walletId = await wallet(alice);

    const res = await upload(alice, walletId, xlsxFile(november()));

    expect(res.statusCode).toBe(202);

    const created = res.json<
      Import & { bank_format: string; file_kind: string; original_filename: string }
    >();

    expect(created).toMatchObject({
      status: "pending",
      bank_format: "privatbank",
      file_kind: "xlsx",
      original_filename: "statement.xlsx",
      total_rows: 0,
    });

    expect(queued).toEqual([created.id]);

    await drain();

    const finished = (await alice.get(`/imports/${created.id}`)).json<Import>();

    expect(finished).toMatchObject({
      status: "completed",
      error: null,
      total_rows: 3,
      imported_count: 3,
      duplicates_skipped: 0,
      skipped_count: 0,
      error_count: 0,
      errors: [],
      errors_truncated: false,
    });

    const list = (await alice.get(`/transactions?wallet_id=${walletId}`)).json<{
      transactions: {
        amount: string;
        settlement_amount: string;
        source: string;
        description: string;
        occurred_at: string;
      }[];
    }>();

    expect(list.transactions.map((tx) => [tx.description, tx.amount, tx.source])).toEqual([
      ["Зарплата", "30000.00", "import"],
      ["Покупка: Сільпо", "-80.00", "import"],
      ["Покупка: АТБ", "-125.50", "import"],
    ]);

    const wallets = (await alice.get("/wallets")).json<{
      wallets: { id: string; balance: string }[];
    }>();

    expect(wallets.wallets.find((item) => item.id === walletId)?.balance).toBe("29794.50");
  });

  describe("the balance before the statement", () => {
    const withBalances = () =>
      privatXlsx([
        privatRow(excelSerial(2026, 11, 28, 4, 0, 0), "Округлення", -1, { balance: 20 }),
        privatRow(excelSerial(2026, 9, 9, 15, 0, 0), "Транспорт", -9, { balance: 21 }),
      ]);

    const walletOf = async (client: TestClient, id: string) =>
      (await client.get("/wallets"))
        .json<{ wallets: { id: string; initial_balance: string; balance: string }[] }>()
        .wallets.find((item) => item.id === id);

    it("is worked out from the statement when no initial balance was entered", async () => {
      const walletId = await wallet(alice);

      await importFile(alice, walletId, xlsxFile(withBalances()));

      expect(await walletOf(alice, walletId)).toMatchObject({
        initial_balance: "30.00",
        balance: "20.00",
      });
    });

    it("leaves an initial balance the user entered as it is", async () => {
      const created = await alice.post("/wallets", {
        name: "Card",
        type: "bank_card",
        currency: "UAH",
        initial_balance: "100.00",
      });

      const walletId = created.json<{ id: string }>().id;

      await importFile(alice, walletId, xlsxFile(withBalances()));

      expect(await walletOf(alice, walletId)).toMatchObject({
        initial_balance: "100.00",
        balance: "90.00",
      });
    });

    it("does not touch a wallet that already has transactions", async () => {
      const walletId = await wallet(alice);

      await importFile(alice, walletId, xlsxFile(november()));
      await importFile(alice, walletId, xlsxFile(withBalances(), "later.xlsx"));

      expect((await walletOf(alice, walletId))?.initial_balance).toBe("0.00");
    });
  });

  it("is idempotent: the same statement again adds nothing", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const again = await importFile(alice, walletId, xlsxFile(november()));

    expect(again).toMatchObject({
      status: "completed",
      total_rows: 3,
      imported_count: 0,
      duplicates_skipped: 3,
    });

    expect((await db.select().from(transactions)).length).toBe(3);
  });

  it("adds only the new rows of an overlapping statement", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const overlapping = privatXlsx([
      PURCHASE(5, "Покупка: Сільпо", -80),
      privatRow(excelSerial(2026, 11, 5, 8, 0), "Кава", -45),
    ]);

    expect(await importFile(alice, walletId, xlsxFile(overlapping))).toMatchObject({
      imported_count: 1,
      duplicates_skipped: 1,
    });

    expect((await db.select().from(transactions)).length).toBe(4);
  });

  it("warns about a row that was also entered by hand, even with the same description", async () => {
    const walletId = await wallet(alice);

    for (const description of ["Lunch", "Lunch"]) {
      await alice.post("/transactions/quick", {
        wallet_id: walletId,
        amount: "-45.00",
        description,
        occurred_at: "2026-11-03T18:30:00Z",
      });
    }

    const imported = (await importFile(
      alice,
      walletId,
      xlsxFile(privatXlsx([PURCHASE(0, "Lunch", -45)])),
    )) as Import & { possible_duplicates_count: number };

    expect(imported).toMatchObject({ imported_count: 1, duplicates_skipped: 0 });
    expect(imported.possible_duplicates_count).toBe(2);
    expect(await db.select().from(transactions)).toHaveLength(3);
  });

  it("warns about rows that match another source in amount and time but not in description, and skips nothing", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const reworded = privatXlsx([
      PURCHASE(0, "ATB Market 12", -125.5),
      PURCHASE(5, "Сільпо", -80),
      PURCHASE(30, "Кава", -45),
    ]);

    const second = (await importFile(alice, walletId, xlsxFile(reworded))) as Import & {
      possible_duplicates_count: number;
      possible_duplicates: { description: string; existing_description: string; amount: string }[];
    };

    expect(second).toMatchObject({ imported_count: 3, duplicates_skipped: 0 });
    expect((await db.select().from(transactions)).length).toBe(6);

    expect(second.possible_duplicates_count).toBe(2);

    expect(second.possible_duplicates.map((d) => [d.description, d.existing_description])).toEqual(
      expect.arrayContaining([
        ["ATB Market 12", expect.stringContaining("АТБ")],
        ["Сільпо", expect.stringContaining("Сільпо")],
      ]),
    );

    expect(second.possible_duplicates.map((d) => d.amount).toSorted()).toEqual([
      "-125.50",
      "-80.00",
    ]);
  });

  it("reports no possible duplicates for a first import or an identical re-import", async () => {
    const walletId = await wallet(alice);

    const first = (await importFile(alice, walletId, xlsxFile(november()))) as Import & {
      possible_duplicates_count: number;
    };

    const again = (await importFile(alice, walletId, xlsxFile(november()))) as Import & {
      possible_duplicates_count: number;
      possible_duplicates: unknown[];
    };

    expect(first.possible_duplicates_count).toBe(0);
    expect(again.possible_duplicates_count).toBe(0);
    expect(again.possible_duplicates).toEqual([]);
  });

  it("keeps two identical purchases of one statement apart, and still dedups them on re-import", async () => {
    const walletId = await wallet(alice);

    const twice = privatXlsx([PURCHASE(0, "Кава", -45), PURCHASE(0, "Кава", -45)]);

    expect(await importFile(alice, walletId, xlsxFile(twice))).toMatchObject({
      imported_count: 2,
      duplicates_skipped: 0,
    });

    expect(await importFile(alice, walletId, xlsxFile(twice))).toMatchObject({
      imported_count: 0,
      duplicates_skipped: 2,
    });

    const once = privatXlsx([PURCHASE(0, "Кава", -45)]);

    expect(await importFile(alice, walletId, xlsxFile(once))).toMatchObject({
      imported_count: 0,
      duplicates_skipped: 1,
    });

    const thrice = privatXlsx([
      PURCHASE(0, "Кава", -45),
      PURCHASE(0, "Кава", -45),
      PURCHASE(0, "Кава", -45),
    ]);

    expect(await importFile(alice, walletId, xlsxFile(thrice))).toMatchObject({
      imported_count: 1,
      duplicates_skipped: 2,
    });
  });

  it("does not bring back a transaction the user deleted", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const [first] = await db.select().from(transactions);

    expect((await alice.delete(`/transactions/${first?.id}`)).statusCode).toBe(204);

    expect(await importFile(alice, walletId, xlsxFile(november()))).toMatchObject({
      imported_count: 0,
      duplicates_skipped: 3,
    });
  });

  it("does not touch what the user edited or categorized", async () => {
    const walletId = await wallet(alice);

    await importFile(alice, walletId, xlsxFile(november()));

    const [first] = await db.select().from(transactions);

    const kind = first?.settlementAmount.startsWith("-") ? "expense" : "income";

    const category = (await alice.get("/categories"))
      .json<{ categories: { id: string; kind: string }[] }>()
      .categories.find((candidate) => candidate.kind === kind);

    await alice.patch(`/transactions/${first?.id}`, { category_id: category?.id });

    await importFile(alice, walletId, xlsxFile(november()));

    const [after] = await db
      .select()
      .from(transactions)
      .where(eq(transactions.id, first?.id as string));

    expect(after?.categoryId).toBe(category?.id);
    expect(after?.amount).toBe(first?.amount);
  });

  it("reports row errors and skipped rows without failing the batch", async () => {
    const walletId = await wallet(alice);

    const mixed = privatXlsx([
      PURCHASE(0, "ok", -10),
      privatRow("31.02.2026 10:00", "bad date", -10),
      privatRow(excelSerial(2026, 11, 3, 11, 0), "zero", 0),
      privatRow(excelSerial(2026, 11, 3, 12, 0), "euro", -10, { currency: "EUR" }),
    ]);

    const result = await importFile(alice, walletId, xlsxFile(mixed));

    expect(result).toMatchObject({
      status: "completed",
      total_rows: 4,
      imported_count: 1,
      skipped_count: 1,
      error_count: 2,
    });

    expect(result.errors).toEqual([
      { row_number: 8, code: "invalid_date", message: expect.any(String) },
      { row_number: 10, code: "currency_mismatch", message: expect.stringContaining("EUR") },
    ]);

    const rows = (await alice.get(`/imports/${result.id}/rows?status=skipped`)).json<{
      rows: { row_number: number; status: string; code: string }[];
      next_after: number | null;
    }>();

    expect(rows.rows).toEqual([
      { row_number: 9, status: "skipped", code: "zero_amount", message: expect.any(String) },
    ]);

    expect(rows.next_after).toBeNull();
  });

  it("pages through the rows of an import", async () => {
    const walletId = await wallet(alice);
    const result = await importFile(alice, walletId, xlsxFile(november()));

    const first = (await alice.get(`/imports/${result.id}/rows?limit=2`)).json<{
      rows: { row_number: number }[];
      next_after: number;
    }>();

    expect(first.rows.map((row) => row.row_number)).toEqual([7, 8]);
    expect(first.next_after).toBe(8);

    const second = (
      await alice.get(`/imports/${result.id}/rows?limit=2&after=${first.next_after}`)
    ).json<{
      rows: { row_number: number; status: string }[];
      next_after: number | null;
    }>();

    expect(second.rows).toEqual([{ row_number: 9, status: "imported", code: null, message: null }]);
    expect(second.next_after).toBeNull();
  });

  it("fails the import, not the batch, for a file with the wrong layout", async () => {
    const walletId = await wallet(alice);

    const result = await importFile(
      alice,
      walletId,
      xlsxFile(buildXlsx([["not"], ["a statement"]])),
    );

    expect(result).toMatchObject({
      status: "failed",
      error: { code: "layout_not_recognized" },
      total_rows: 0,
    });

    expect((await db.select().from(transactions)).length).toBe(0);
  });

  it("fails the import when the file is not in the chosen bank's layout", async () => {
    const walletId = await wallet(alice);

    const result = await importFile(alice, walletId, xlsxFile(buildXlsx([["a"]])), {
      bank_format: "revolut",
    });

    expect(result).toMatchObject({ status: "failed", error: { code: "layout_not_recognized" } });
  });

  it("imports a Revolut CSV into a wallet of the same currency", async () => {
    const walletId = await wallet(alice, "EUR");

    const csv = revolutCsv([
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "2026-11-04 08:30:00",
        "Starbucks",
        "-4.50",
        "0.00",
        "EUR",
        "COMPLETED",
        "995.50",
      ),
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-05 09:00:00",
        "",
        "Pending",
        "-1.00",
        "0.00",
        "EUR",
        "PENDING",
        "",
      ),
    ]);

    const result = await importFile(
      alice,
      walletId,
      { name: "revolut.csv", type: "text/csv", content: csv },
      { bank_format: "revolut" },
    );

    expect(result).toMatchObject({
      status: "completed",
      imported_count: 1,
      skipped_count: 1,
      total_rows: 2,
    });
  });

  it("imports a Wise CSV", async () => {
    const walletId = await wallet(alice, "EUR");

    const csv = wiseCsv([
      wiseLine({
        "TransferWise ID": "CARD-1",
        Date: "22-11-2026",
        "Date Time": "22-11-2026 10:20:36.994",
        Amount: "-12.50",
        Currency: "EUR",
        Description: "Card transaction of 12.50 EUR issued by Bakery",
      }),
    ]);

    const file = { name: "statement.csv", type: "text/csv", content: csv };

    expect(await importFile(alice, walletId, file, { bank_format: "wise" })).toMatchObject({
      status: "completed",
      imported_count: 1,
    });

    expect(await importFile(alice, walletId, file, { bank_format: "wise" })).toMatchObject({
      status: "completed",
      imported_count: 0,
      duplicates_skipped: 1,
    });
  });

  it("imports a Wise PDF, and refuses a file that is not a PDF", async () => {
    const walletId = await wallet(alice, "EUR");

    const pdf = {
      name: "statement.pdf",
      type: "application/pdf",
      content: buildPdf([
        [
          [{ text: "EUR statement", x: 40 }],
          [
            { text: "Description", x: 40 },
            { text: "Incoming", x: 330 },
            { text: "Outgoing", x: 400 },
            { text: "Amount", x: 480 },
          ],
          [
            { text: "Card transaction of 12.50 EUR issued by Bakery", x: 40 },
            { text: "12.50", x: 408 },
            { text: "987.50", x: 475 },
          ],
          [{ text: "Transaction: CARD-77", x: 40 }],
          [{ text: "22 November 2026", x: 40 }],
        ],
      ]),
    };

    const result = await importFile(alice, walletId, pdf, { bank_format: "wise" });

    expect(result).toMatchObject({ status: "completed", imported_count: 1, file_kind: "pdf" });

    expect(
      (
        await upload(
          alice,
          walletId,
          { ...pdf, content: Buffer.from("a,b\n") },
          { bank_format: "wise" },
        )
      ).statusCode,
    ).toBe(415);
  });

  it("accepts a PDF in the PrivatBank format and fails one that is not its statement", async () => {
    const walletId = await wallet(alice, "UAH");

    const result = await importFile(
      alice,
      walletId,
      {
        name: "statement.pdf",
        type: "application/pdf",
        content: buildPdf([[[{ text: "Some other document", x: 40 }]]]),
      },
      { bank_format: "privatbank" },
    );

    expect(result).toMatchObject({ status: "failed", error: { code: "layout_not_recognized" } });
  });

  it("fails an import of a PDF that cannot be read", async () => {
    const walletId = await wallet(alice, "EUR");

    const result = await importFile(
      alice,
      walletId,
      { name: "bad.pdf", type: "application/pdf", content: Buffer.from("%PDF-1.4\nnonsense") },
      { bank_format: "wise" },
    );

    expect(result).toMatchObject({ status: "failed", error: { code: "invalid_pdf" } });
  });

  it("imports with a generic column mapping", async () => {
    const walletId = await wallet(alice);

    const mapping = JSON.stringify({
      date: "When",
      date_format: "DD.MM.YYYY",
      description: "What",
      amount: "How much",
    });

    const csv = Buffer.from(
      "When;What;How much\n03.11.2026;Coffee;-45,50\n04.11.2026;Salary;1000,00\n",
    );

    const result = await importFile(
      alice,
      walletId,
      { name: "any.csv", type: "text/csv", content: csv },
      { bank_format: "generic", mapping },
    );

    expect(result).toMatchObject({ status: "completed", imported_count: 2 });
  });

  it("fails a generic import whose mapped column is not in the file", async () => {
    const walletId = await wallet(alice);

    const mapping = JSON.stringify({ date: "When", date_format: "ISO", amount: "Nope" });
    const csv = Buffer.from("When,Amount\n2026-11-03,-1\n");

    const result = await importFile(
      alice,
      walletId,
      { name: "any.csv", type: "text/csv", content: csv },
      { bank_format: "generic", mapping },
    );

    expect(result).toMatchObject({ status: "failed", error: { code: "mapping_column_not_found" } });
  });
});

describe("upload checks", () => {
  const csv = (content = "a,b\n1,2\n") => ({
    name: "s.csv",
    type: "text/csv",
    content: Buffer.from(content),
  });

  it("requires authentication", async () => {
    const res = await app.inject({ method: "POST", url: "/api/v1/transactions/import" });

    expect(res.statusCode).toBe(401);
  });

  it("requires multipart/form-data", async () => {
    const res = await alice.post("/transactions/import", { wallet_id: "x" });

    expect(res.statusCode).toBe(415);
  });

  it("validates the form fields", async () => {
    const walletId = await wallet(alice);

    expect(
      (await alice.upload("/transactions/import", { bank_format: "privatbank" }, csv())).statusCode,
    ).toBe(400);

    expect(
      (
        await alice.upload(
          "/transactions/import",
          { wallet_id: "nope", bank_format: "privatbank" },
          csv(),
        )
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await alice.upload(
          "/transactions/import",
          { wallet_id: walletId, bank_format: "monzo" },
          csv(),
        )
      ).statusCode,
    ).toBe(400);

    expect(
      (
        await alice.upload("/transactions/import", {
          wallet_id: walletId,
          bank_format: "privatbank",
        })
      ).statusCode,
    ).toBe(400);
  });

  it("refuses a file in the wrong field or a second file", async () => {
    const walletId = await wallet(alice);

    const res = await alice.upload(
      "/transactions/import",
      { wallet_id: walletId, bank_format: "privatbank" },
      { ...csv(), field: "document" },
    );

    expect(res.statusCode).toBe(400);
  });

  it("refuses another extension", async () => {
    const walletId = await wallet(alice);

    for (const name of ["s.docx", "s.xls", "s.txt", "s", "s.csv.exe", "s.xlsx.csv.png"]) {
      const res = await upload(alice, walletId, {
        name,
        type: "text/csv",
        content: Buffer.from("a,b\n"),
      });

      expect([name, res.statusCode]).toEqual([name, 415]);
      expect(res.json<{ error: { code: string } }>().error.code).toBe("unsupported_file_type");
    }
  });

  it("refuses a type the extension cannot have", async () => {
    const walletId = await wallet(alice);

    for (const type of ["image/png", "text/html", "application/pdf", "application/x-msdownload"]) {
      expect([type, (await upload(alice, walletId, { ...csv(), type })).statusCode]).toEqual([
        type,
        415,
      ]);
    }

    expect(
      (await upload(alice, walletId, { ...xlsxFile(november()), type: "text/csv" })).statusCode,
    ).toBe(415);
  });

  it("looks at the content, not the name or the claimed type", async () => {
    const walletId = await wallet(alice);

    const cases: [string, { name: string; type: string; content: Buffer }, string][] = [
      [
        "an XLSX named .csv",
        { name: "s.csv", type: "text/csv", content: november() },
        "file_content_mismatch",
      ],
      [
        "text named .xlsx",
        { name: "s.xlsx", type: XLSX_TYPE, content: Buffer.from("a,b\n1,2\n") },
        "file_content_mismatch",
      ],
      [
        "a PDF named .csv",
        { name: "s.csv", type: "text/csv", content: Buffer.from("%PDF-1.7\n...") },
        "file_content_mismatch",
      ],
      [
        "a PDF named .xlsx",
        { name: "s.xlsx", type: XLSX_TYPE, content: Buffer.from("%PDF-1.7\n...") },
        "file_content_mismatch",
      ],
      [
        "a binary file named .csv",
        { name: "s.csv", type: "text/csv", content: Buffer.from([0x4d, 0x5a, 0, 0, 1, 2, 3]) },
        "file_content_mismatch",
      ],
      [
        "a legacy XLS named .xlsx",
        {
          name: "s.xlsx",
          type: XLSX_TYPE,
          content: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]),
        },
        "file_content_mismatch",
      ],
      [
        "a ZIP that is not a workbook",
        { name: "s.xlsx", type: XLSX_TYPE, content: Buffer.from("PK\u0003\u0004junk") },
        "file_content_mismatch",
      ],
    ];

    for (const [label, file, code] of cases) {
      const res = await upload(alice, walletId, file);

      expect([label, res.statusCode, res.json<{ error: { code: string } }>().error.code]).toEqual([
        label,
        415,
        code,
      ]);
    }

    expect(queued).toEqual([]);
    expect((await db.select().from(imports)).length).toBe(0);
  });

  it("refuses an empty file and one over 10 MB", async () => {
    const walletId = await wallet(alice);

    expect((await upload(alice, walletId, csv(""))).statusCode).toBe(400);

    const exactly = Buffer.alloc(10 * 1024 * 1024, "a,b\n");
    const tooBig = Buffer.alloc(10 * 1024 * 1024 + 1, "a,b\n");

    const big = await upload(alice, walletId, { name: "s.csv", type: "text/csv", content: tooBig });

    expect(big.statusCode).toBe(413);
    expect(big.json<{ error: { code: string } }>().error.code).toBe("file_too_large");

    expect(
      (await upload(alice, walletId, { name: "s.csv", type: "text/csv", content: exactly }))
        .statusCode,
    ).toBe(202);
  });

  it("only lets the owner import into a wallet", async () => {
    const aliceWallet = await wallet(alice);

    const res = await upload(bob, aliceWallet, csv());

    expect(res.statusCode).toBe(404);
    expect((await db.select().from(imports)).length).toBe(0);
  });

  it("refuses an archived wallet", async () => {
    const walletId = await wallet(alice);

    await alice.patch(`/wallets/${walletId}`, { archived: true });

    expect((await upload(alice, walletId, csv())).statusCode).toBe(409);
  });

  it("needs a mapping for the generic format and refuses one for the others", async () => {
    const walletId = await wallet(alice);

    const generic = await upload(alice, walletId, csv(), { bank_format: "generic" });

    expect(generic.statusCode).toBe(400);
    expect(generic.json<{ error: { code: string } }>().error.code).toBe("mapping_required");

    const invalid = await upload(alice, walletId, csv(), {
      bank_format: "generic",
      mapping: JSON.stringify({ date: "a" }),
    });

    expect(invalid.statusCode).toBe(400);

    expect(invalid.json<{ error: { code: string; details: unknown[] } }>().error).toMatchObject({
      code: "invalid_mapping",
    });

    expect(
      (await upload(alice, walletId, csv(), { bank_format: "generic", mapping: "{not json" }))
        .statusCode,
    ).toBe(400);

    expect(
      (await upload(alice, walletId, csv(), { bank_format: "revolut", mapping: "{}" })).statusCode,
    ).toBe(400);
  });

  it("answers 503 and marks the import failed when it cannot be queued", async () => {
    const walletId = await wallet(alice);

    failQueue = true;

    const res = await upload(alice, walletId, xlsxFile(november()));

    expect(res.statusCode).toBe(503);

    const [row] = await db.select().from(imports);

    expect(row).toMatchObject({
      status: "failed",
      errorCode: "queue_unavailable",
      fileContent: null,
    });
  });

  it("stores only the base name of the uploaded file", async () => {
    const walletId = await wallet(alice);

    const res = await upload(alice, walletId, {
      ...xlsxFile(november()),
      name: "..\\..\\evil/../my statement.xlsx",
    });

    expect(res.json<{ original_filename: string }>().original_filename).toBe("my statement.xlsx");
  });
});

describe("access to imports", () => {
  it("shows an import only to its owner", async () => {
    const walletId = await wallet(alice);
    const mine = await importFile(alice, walletId, xlsxFile(november()));

    expect((await bob.get(`/imports/${mine.id}`)).statusCode).toBe(404);
    expect((await bob.get(`/imports/${mine.id}/rows`)).statusCode).toBe(404);
    expect((await bob.get("/imports")).json<{ imports: unknown[] }>().imports).toEqual([]);

    expect(
      (await alice.get("/imports"))
        .json<{ imports: { id: string }[] }>()
        .imports.map((item) => item.id),
    ).toEqual([mine.id]);
  });

  it("answers 404 for an unknown import and 400 for a malformed id", async () => {
    expect((await alice.get("/imports/00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await alice.get("/imports/nope")).statusCode).toBe(400);
  });

  it("never returns the uploaded bytes or the raw rows", async () => {
    const walletId = await wallet(alice);
    const res = await upload(alice, walletId, xlsxFile(november()));

    await drain();

    const body = (await alice.get(`/imports/${res.json<Import>().id}`)).body;

    expect(body).not.toContain("file_content");
    expect(body).not.toContain("5168");
  });
});

describe("retention of files and raw data", () => {
  it("keeps the uploaded file only until it has been parsed", async () => {
    const walletId = await wallet(alice);
    const res = await upload(alice, walletId, xlsxFile(november()));

    const id = res.json<Import>().id;

    const [pending] = await db.select().from(imports).where(eq(imports.id, id));

    expect(pending?.fileContent?.length).toBeGreaterThan(0);

    await drain();

    const [done] = await db.select().from(imports).where(eq(imports.id, id));

    expect(done?.fileContent).toBeNull();
  });

  it("drops the file of a failed import too", async () => {
    const walletId = await wallet(alice);
    const failed = await importFile(alice, walletId, xlsxFile(buildXlsx([["nothing useful"]])));

    expect(failed.status).toBe("failed");

    const [row] = await db.select().from(imports).where(eq(imports.id, failed.id));

    expect(row?.fileContent).toBeNull();
  });

  it("keeps the raw rows, then clears them after 90 days but keeps the outcomes", async () => {
    const walletId = await wallet(alice);
    const result = await importFile(alice, walletId, xlsxFile(november()));

    const before = await db.select().from(importRows).where(eq(importRows.importId, result.id));

    expect(before).toHaveLength(3);
    expect(before.every((row) => Array.isArray(row.raw))).toBe(true);
    expect(before[0]?.raw).toContain("Покупка: АТБ");

    const run = (at: () => Date) =>
      importRetentionJob({ db, now: at }).run(
        {},
        { logger: silent as never, jobId: "1", attempt: 1 },
      );

    expect(
      await run(() => new Date(Date.now() + (RAW_DATA_RETENTION_DAYS - 1) * 86_400_000)),
    ).toMatchObject({ rawCleared: 0 });

    expect(
      await run(() => new Date(Date.now() + (RAW_DATA_RETENTION_DAYS + 1) * 86_400_000)),
    ).toMatchObject({ rawCleared: 3 });

    const after = await db.select().from(importRows).where(eq(importRows.importId, result.id));

    expect(after).toHaveLength(3);
    expect(after.every((row) => row.raw === null && row.status === "imported")).toBe(true);

    expect(
      await run(() => new Date(Date.now() + (RAW_DATA_RETENTION_DAYS + 1) * 86_400_000)),
    ).toMatchObject({ rawCleared: 0 });
  });

  it("fails and clears an upload whose job never ran", async () => {
    const walletId = await wallet(alice);
    const res = await upload(alice, walletId, xlsxFile(november()));

    const id = res.json<Import>().id;

    const run = (hours: number) =>
      importRetentionJob({ db, now: () => new Date(Date.now() + hours * 3_600_000) }).run(
        {},
        { logger: silent as never, jobId: "1", attempt: 1 },
      );

    expect(await run(23)).toMatchObject({ expired: 0 });
    expect(await run(25)).toMatchObject({ expired: 1 });

    const [row] = await db.select().from(imports).where(eq(imports.id, id));

    expect(row).toMatchObject({ status: "failed", errorCode: "expired", fileContent: null });
  });
});

describe("processing is safe to repeat", () => {
  it("ignores an import that is already finished", async () => {
    const walletId = await wallet(alice);
    const res = await upload(alice, walletId, xlsxFile(november()));

    const id = res.json<Import>().id;

    expect(await processImport(db, id, silent)).toMatchObject({
      outcome: "completed",
      imported: 3,
    });

    expect(await processImport(db, id, silent)).toEqual({ outcome: "ignored" });

    expect(await processImport(db, "00000000-0000-4000-8000-000000000000", silent)).toEqual({
      outcome: "ignored",
    });
  });

  it("finishes correctly after a crash left some batches stored (counts stay exact)", async () => {
    const walletId = await wallet(alice);
    const res = await upload(alice, walletId, xlsxFile(november()));

    const id = res.json<Import>().id;

    await processImport(db, id, silent);

    const [saved] = await db.select().from(imports).where(eq(imports.id, id));

    await db
      .update(imports)
      .set({
        status: "processing",
        fileContent: Buffer.from(november()),
        totalRows: 0,
        importedCount: 0,
      })
      .where(eq(imports.id, id));

    expect(saved?.status).toBe("completed");

    expect(await processImport(db, id, silent)).toMatchObject({
      outcome: "completed",
      imported: 3,
    });

    const finished = (await alice.get(`/imports/${id}`)).json<Import>();

    expect(finished).toMatchObject({ imported_count: 3, duplicates_skipped: 0, total_rows: 3 });
    expect((await db.select().from(transactions)).length).toBe(3);
  });

  it("never lets one user's import write into another user's wallet", async () => {
    const aliceWallet = await wallet(alice);
    const res = await upload(alice, aliceWallet, xlsxFile(november()));

    const id = res.json<Import>().id;

    const bobWallet = await wallet(bob);

    await db.update(imports).set({ walletId: bobWallet }).where(eq(imports.id, id));

    expect(await processImport(db, id, silent)).toEqual({
      outcome: "failed",
      code: "wallet_not_found",
    });

    expect((await db.select().from(transactions)).length).toBe(0);
  });
});

describe("a PDF of an unknown bank", () => {
  const line = (date: string, text: string, amount: string, balance: string) => [
    { text: date, x: 40 },
    { text, x: 130 },
    { text: amount, x: 330 },
    { text: balance, x: 440 },
  ];

  const statement = (header: string[], last = "1400.00") => ({
    name: "statement.pdf",
    type: "application/pdf",
    content: buildPdf([
      [
        [{ text: "Demo Bank", x: 40 }],
        header.map((text, index) => ({ text, x: [40, 130, 330, 440][index]! })),
        line("01.12.2026", "Coffee shop", "-100.00 UAH", "900.00"),
        [
          { text: "14:30", x: 40 },
          { text: "Kyiv, Khreshchatyk", x: 130 },
        ],
        line("02.12.2026", "Salary", "600.00", "1500.00"),
        line("03.12.2026", "Books", "-50.00", last),
      ],
    ]),
  });

  const WORDS = ["Date", "Description", "Amount", "Balance"];

  async function preview(client: TestClient, walletId: string, file: object, extra = {}) {
    const res = await client.upload(
      "/transactions/import/preview",
      { wallet_id: walletId, ...extra },
      file as { name: string; type: string; content: Buffer },
    );

    return { status: res.statusCode, body: res.json() };
  }

  it("previews the columns and rows, and points at a balance that does not add up", async () => {
    const walletId = await wallet(alice, "UAH");

    const { status, body } = await preview(alice, walletId, statement(WORDS));

    expect(status).toBe(200);

    expect(body).toMatchObject({
      header_line: 2,
      columns: WORDS,
      template_used: false,
      total_rows: 3,
      error_count: 0,
      mapping: { date: 1, description: 2, amount: 3, balance: 4, date_format: "DD.MM.YYYY" },
      balance: {
        checked: 2,
        mismatch_count: 1,
        mismatches: [{ row_number: 4, expected: "1450.00", actual: "1400.00" }],
      },
    });

    expect(body.rows[0].transaction).toMatchObject({
      amount: "-100.00",
      description: "Coffee shop Kyiv, Khreshchatyk",
      occurred_at: "2026-12-01T12:30:00.000Z",
    });
  });

  it("answers previews asked at the same moment, each in its turn", async () => {
    const walletId = await wallet(alice, "UAH");

    const answers = await Promise.all(
      [1, 2, 3].map(() => preview(alice, walletId, statement(WORDS))),
    );

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
  });

  it("imports it and remembers the layout for the next statement", async () => {
    const walletId = await wallet(alice, "UAH");

    const file = statement(WORDS, "1450.00");

    const first = await preview(alice, walletId, file);

    const done = await importFile(alice, walletId, file, {
      bank_format: "generic",
      mapping: JSON.stringify(first.body.mapping),
    });

    expect(done).toMatchObject({ status: "completed", imported_count: 3, file_kind: "pdf" });

    expect((await preview(alice, walletId, file)).body.template_used).toBe(true);

    const bobWallet = await wallet(bob, "UAH");

    expect((await preview(bob, bobWallet, file)).body.template_used).toBe(false);
    expect((await preview(bob, walletId, file)).status).toBe(404);
  });

  it("lets the header be chosen by hand when its words are unknown", async () => {
    const walletId = await wallet(alice, "UAH");

    const file = statement(["Kiedy", "Co", "Ile", "Po"]);

    const unknown = await preview(alice, walletId, file);

    expect(unknown.body).toMatchObject({ header_line: null, rows: [], mapping: null });
    expect(unknown.body.lines[1]).toEqual(["Kiedy", "Co", "Ile", "Po"]);

    const chosen = await preview(alice, walletId, file, { header_line: "2" });

    expect(chosen.body).toMatchObject({ header_line: 2, total_rows: 3, mapping: null });

    const mapped = await preview(alice, walletId, file, {
      header_line: "2",
      mapping: JSON.stringify({ date: 1, description: 2, amount: 3, date_format: "DD.MM.YYYY" }),
    });

    expect(mapped.body.rows[0].transaction).toMatchObject({ amount: "-100.00" });
  });

  it("says that a scan cannot be read", async () => {
    const walletId = await wallet(alice, "UAH");

    const { status, body } = await preview(alice, walletId, {
      name: "scan.pdf",
      type: "application/pdf",
      content: buildPdf([[]]),
    });

    expect(status).toBe(400);
    expect(body.error.code).toBe("pdf_no_text");
  });
});
