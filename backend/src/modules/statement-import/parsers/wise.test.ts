import { describe, expect, it } from "vitest";
import { buildPdf, type TestPdfLine } from "../../../test/pdf-writer.js";
import { wiseCsv, wiseLine } from "../../../test/statement-fixtures.js";
import { buildXlsx } from "../../../test/xlsx-writer.js";
import { readCsv } from "../readers/csv.reader.js";
import { readPdf } from "../readers/pdf.reader.js";
import { readXlsx } from "../readers/xlsx.reader.js";
import { StatementFileError, type RowOutcome } from "../types.js";
import { WISE_HEADER } from "../../../test/statement-fixtures.js";
import { wiseParser } from "./wise.parser.js";

const transactions = (outcomes: RowOutcome[]) =>
  outcomes.flatMap((outcome) => (outcome.kind === "transaction" ? [outcome.transaction] : []));

const parseCsv = (bytes: Buffer, walletCurrency = "EUR") =>
  wiseParser.parse(readCsv(bytes), { walletCurrency });

describe("Wise CSV / Excel parser", () => {
  it("reads a card payment, a top-up and a transfer, with the Wise id as the key", () => {
    const outcomes = parseCsv(
      wiseCsv([
        wiseLine({
          "TransferWise ID": "CARD-1",
          Date: "22-11-2026",
          "Date Time": "22-11-2026 10:20:36.994",
          Amount: "-12.50",
          Currency: "EUR",
          Description: "Card transaction of 12.50 EUR issued by Bakery",
          "Total fees": "0.00",
        }),
        wiseLine({
          "TransferWise ID": "TRANSFER-2",
          Date: "23-11-2026",
          "Date Time": "23-11-2026 08:00:00.000",
          Amount: "1000.00",
          Currency: "EUR",
          Description: "Received money from Acme with reference Salary",
        }),
      ]),
    );

    expect(transactions(outcomes)).toEqual([
      {
        occurredAt: new Date("2026-11-22T10:20:36.000Z"),
        amount: "-12.50",
        currency: "EUR",
        settlementAmount: "-12.50",
        description: "Card transaction of 12.50 EUR issued by Bakery",
        providerTransactionId: "CARD-1",
      },
      {
        occurredAt: new Date("2026-11-23T08:00:00.000Z"),
        amount: "1000.00",
        currency: "EUR",
        settlementAmount: "1000.00",
        description: "Received money from Acme with reference Salary",
        providerTransactionId: "TRANSFER-2",
      },
    ]);

    expect(outcomes.map((outcome) => outcome.rowNumber)).toEqual([2, 3]);
  });

  it("keeps the purchase in the foreign currency; the amount is what the account paid, fee included", () => {
    const [row] = transactions(
      parseCsv(
        wiseCsv([
          wiseLine({
            "TransferWise ID": "CARD-9",
            Date: "22-11-2026",
            "Date Time": "22-11-2026 10:20:36.994",
            Amount: "-49.89",
            Currency: "EUR",
            Description: "Card transaction of 54.48 USD issued by Ovhcloud",
            "Exchange From": "EUR",
            "Exchange To": "USD",
            "Exchange Rate": "1.09680",
            "Total fees": "0.22",
            "Exchange To Amount": "54.48",
            "Transaction Type": "DEBIT",
            "Transaction Details Type": "CARD",
          }),
        ]),
      ),
    );

    expect(row).toMatchObject({ amount: "-54.48", currency: "USD", settlementAmount: "-49.89" });
  });

  it("imports a conversion between balances in the account currency", () => {
    const [row] = transactions(
      parseCsv(
        wiseCsv([
          wiseLine({
            "TransferWise ID": "BALANCE-3",
            Date: "24-11-2026",
            Amount: "-100.00",
            Currency: "EUR",
            Description: "Converted 100.00 EUR to 4,200.00 UAH",
            "Exchange From": "EUR",
            "Exchange To": "UAH",
            "Exchange To Amount": "4200.00",
            "Transaction Details Type": "CONVERSION",
          }),
        ]),
      ),
    );

    expect(row).toMatchObject({ amount: "-100.00", currency: "EUR" });
    // The day only: the start of that day.
    expect(row?.occurredAt.toISOString()).toBe("2026-11-24T00:00:00.000Z");
  });

  it("finds the columns by name, whatever their order and however many there are", () => {
    const grid = [
      ["Description", "Currency", "Amount", "Date"],
      ["Coffee", "EUR", "-3.20", "01-11-2026"],
    ];

    expect(transactions(wiseParser.parse(grid, { walletCurrency: "EUR" }))).toHaveLength(1);
  });

  it("reads an Excel statement with number cells", () => {
    const bytes = buildXlsx([WISE_HEADER, wiseRow({ Amount: -12.5, Date: "02-11-2026" })]);

    const [tx] = transactions(wiseParser.parse(readXlsx(bytes), { walletCurrency: "EUR" }));

    expect(tx).toMatchObject({ amount: "-12.50", description: "Tea" });
  });

  it("does not key a row by an id that repeats in the file", () => {
    const outcomes = parseCsv(
      wiseCsv(
        ["-1.00", "-2.00"].map((amount) =>
          wiseLine({
            "TransferWise ID": "TRANSFER-5",
            Date: "01-11-2026",
            Amount: amount,
            Currency: "EUR",
            Description: "Transfer and its fee",
          }),
        ),
      ),
    );

    expect(transactions(outcomes).map((tx) => tx.providerTransactionId)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("fails a row in another currency, and skips a zero amount", () => {
    const outcomes = parseCsv(
      wiseCsv([
        wiseLine({ Date: "01-11-2026", Amount: "-5.00", Currency: "USD", Description: "x" }),
        wiseLine({ Date: "01-11-2026", Amount: "0.00", Currency: "EUR", Description: "y" }),
        wiseLine({ Date: "31-02-2026", Amount: "-1.00", Currency: "EUR", Description: "z" }),
      ]),
    );

    expect(
      outcomes.map((outcome) => (outcome.kind === "transaction" ? "ok" : outcome.code)),
    ).toEqual(["currency_mismatch", "zero_amount", "invalid_date"]);
  });

  it("refuses a file without the Wise columns", () => {
    expect(() => wiseParser.parse([["a", "b"]], { walletCurrency: "EUR" })).toThrow(
      StatementFileError,
    );
  });
});

function wiseRow(fields: Record<string, string | number>) {
  return WISE_HEADER.map((name) => {
    if (name === "Currency") return "EUR";
    if (name === "Description") return "Tea";

    return fields[name] ?? null;
  });
}

/* ------------------------------------------------------------------ PDF */

const HEADER: TestPdfLine = [
  { text: "Description", x: 40 },
  { text: "Incoming", x: 330 },
  { text: "Outgoing", x: 400 },
  { text: "Amount", x: 480 },
];

const parseWisePdf = wiseParser.parsePdf as NonNullable<typeof wiseParser.parsePdf>;

const parsePdf = async (pages: TestPdfLine[][], walletCurrency = "EUR") =>
  parseWisePdf(await readPdf(buildPdf(pages)), { walletCurrency });

describe("PDF reader", () => {
  it("returns lines top to bottom with cells left to right", async () => {
    const lines = await readPdf(
      buildPdf([
        [
          [
            { text: "Hello", x: 40 },
            { text: "World", x: 300 },
          ],
          [{ text: "Next", x: 40 }],
        ],
      ]),
    );

    expect(lines.map((line) => line.cells.map((cell) => cell.text))).toEqual([
      ["Hello", "World"],
      ["Next"],
    ]);
    expect(lines[0]?.cells[1]?.x0).toBeCloseTo(300);
  });

  it("refuses bytes that are not a PDF", async () => {
    await expect(readPdf(Buffer.from("%PDF-1.4\nnonsense"))).rejects.toMatchObject({
      code: "invalid_pdf",
    });
  });
});

describe("Wise PDF parser", () => {
  const statement: TestPdfLine[] = [
    [{ text: "EUR statement", x: 40 }],
    HEADER,
    [
      { text: "Card transaction of 12.50 EUR issued by Bakery", x: 40 },
      { text: "12.50", x: 408 },
      { text: "1,987.50", x: 475 },
    ],
    [{ text: "Card ending in 1234 Jane Doe", x: 40 }],
    [{ text: "Transaction: CARD-77", x: 40 }],
    [{ text: "22 November 2026", x: 40 }],
    [
      { text: "Received money from Acme", x: 40 },
      { text: "1,000.00", x: 328 },
      { text: "2,987.50", x: 475 },
    ],
    [{ text: "with reference Salary", x: 40 }],
    [{ text: "23 November 2026", x: 40 }],
  ];

  it("reads transactions: direction from the column, date from the line after, id from the Transaction line", async () => {
    const outcomes = await parsePdf([statement]);

    expect(transactions(outcomes)).toEqual([
      {
        occurredAt: new Date("2026-11-22T12:00:00.000Z"),
        amount: "-12.50",
        currency: "EUR",
        settlementAmount: "-12.50",
        description: "Card transaction of 12.50 EUR issued by Bakery Card ending in 1234 Jane Doe",
        providerTransactionId: "CARD-77",
      },
      {
        occurredAt: new Date("2026-11-23T12:00:00.000Z"),
        amount: "1000.00",
        currency: "EUR",
        settlementAmount: "1000.00",
        description: "Received money from Acme with reference Salary",
      },
    ]);

    expect(outcomes.map((outcome) => outcome.rowNumber)).toEqual([1, 2]);
  });

  it("continues over a page break, ignoring the repeated header and the page number", async () => {
    const second: TestPdfLine[] = [
      HEADER,
      [
        { text: "Sent money to Bob", x: 40 },
        { text: "5.00", x: 412 },
        { text: "2,982.50", x: 475 },
      ],
      [{ text: "Page 2 of 2", x: 250 }],
      [{ text: "24 November 2026", x: 40 }],
    ];

    expect(transactions(await parsePdf([statement, second]))).toHaveLength(3);
  });

  it("makes a transaction without a closing date an error row", async () => {
    const outcomes = await parsePdf([statement.slice(0, 4)]);

    expect(outcomes).toMatchObject([{ kind: "error", code: "invalid_date", rowNumber: 1 }]);
  });

  it("reports a currency different from the wallet's", async () => {
    expect(await parsePdf([statement], "UAH")).toMatchObject([
      { kind: "error", code: "currency_mismatch" },
      { kind: "error", code: "currency_mismatch" },
    ]);
  });

  it("fails the file when the table header is missing", async () => {
    await expect(parsePdf([[[{ text: "Just some text", x: 40 }]]])).rejects.toMatchObject({
      code: "layout_not_recognized",
    });
  });
});
