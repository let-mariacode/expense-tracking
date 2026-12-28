import { describe, expect, it } from "vitest";

import {
  excelSerial,
  privatRow,
  privatXlsx,
  revolutCsv,
  revolutLine,
} from "../../../test/statement-fixtures.js";
import { buildXlsx } from "../../../test/xlsx-writer.js";
import { readCsv } from "../readers/csv.reader.js";
import { readXlsx } from "../readers/xlsx.reader.js";
import { StatementFileError, type RowOutcome } from "../types.js";

import { genericMappingSchema, type GenericMapping } from "./generic.mapping.js";
import { createGenericParser } from "./generic.parser.js";
import { privatbankParser } from "./privatbank.parser.js";
import { revolutParser } from "./revolut.parser.js";

const transactions = (outcomes: RowOutcome[]) =>
  outcomes.flatMap((outcome) => (outcome.kind === "transaction" ? [outcome.transaction] : []));

const parseSheet = (bytes: Buffer, walletCurrency = "UAH") =>
  privatbankParser.parse(readXlsx(bytes), { walletCurrency });

describe("PrivatBank parser", () => {
  it("skips the title rows and the totals, and reads Excel dates and numbers", () => {
    const outcomes = parseSheet(
      privatXlsx([
        privatRow(excelSerial(2026, 11, 3, 14, 5, 9), "Покупка: АТБ", -125.5, { balance: 874.5 }),
        privatRow(excelSerial(2026, 11, 4, 9, 0), "Зарплата", 30000, { category: "Пополнение" }),
      ]),
    );

    expect(outcomes.map((outcome) => outcome.rowNumber)).toEqual([7, 8]);

    expect(transactions(outcomes)).toEqual([
      {
        occurredAt: new Date("2026-11-03T12:05:09.000Z"),
        amount: "-125.50",
        currency: "UAH",
        settlementAmount: "-125.50",
        description: "Покупка: АТБ",
      },
      {
        occurredAt: new Date("2026-11-04T07:00:00.000Z"),
        amount: "30000.00",
        currency: "UAH",
        settlementAmount: "30000.00",
        description: "Зарплата",
      },
    ]);
  });

  it("reads text dates, comma decimals and multi-line descriptions as they are", () => {
    const description = "Покупка: АТБ\r\n Код авторизации: 123456";

    const [row] = transactions(
      parseSheet(
        privatXlsx([
          privatRow("03.11.2026 14:05:09", description, "-1 234,50", {
            foreignAmount: "-1 234,50",
          }),
        ]),
      ),
    );

    expect(row?.amount).toBe("-1234.50");
    expect(row?.description).toBe("Покупка: АТБ\n Код авторизации: 123456");
    expect(row?.occurredAt.toISOString()).toBe("2026-11-03T12:05:09.000Z");
  });

  it("reads a date without seconds", () => {
    expect(
      transactions(
        parseSheet(privatXlsx([privatRow("03.11.2026 14:05", "x", "-1.00")])),
      )[0]?.occurredAt.toISOString(),
    ).toBe("2026-11-03T12:05:00.000Z");
  });

  it("keeps both amounts of a foreign-currency purchase, and takes the sign from the card amount", () => {
    const [row] = transactions(
      parseSheet(
        privatXlsx([
          privatRow("03.11.2026 14:05:09", "Amazon", -1850.35, {
            foreignAmount: 44.99,
            foreignCurrency: "USD",
          }),
        ]),
      ),
    );

    expect(row).toMatchObject({ amount: "-44.99", currency: "USD", settlementAmount: "-1850.35" });
  });

  it("treats empty transaction columns as the card amount and currency", () => {
    const [row] = transactions(
      parseSheet(
        privatXlsx([
          ["03.11.2026 14:05:09", "Кафе", "**** 1234", "Кафе", "-50,00", "UAH", null, null, null],
        ]),
      ),
    );

    expect(row).toMatchObject({ amount: "-50.00", currency: "UAH", settlementAmount: "-50.00" });
  });

  it("reports row errors without failing the file, with the row's number in the file", () => {
    const outcomes = parseSheet(
      privatXlsx([
        privatRow("03.11.2026 14:05:09", "ok", "-10.00"),
        privatRow("31.02.2026 10:00", "bad date", "-10.00"),
        privatRow("03.11.2026 14:05:09", "bad amount", "ten"),
        privatRow("03.11.2026 14:05:09", "too precise", "-10.005"),
        privatRow("03.11.2026 14:05:09", "euro card", "-10.00", { currency: "EUR" }),
        privatRow("03.11.2026 14:05:09", "no currency", "-10.00", { currency: "грн" }),
        privatRow("03.11.2026 14:05:09", "zero", "0.00"),
      ]),
    );

    expect(
      outcomes.map((outcome) => [
        outcome.rowNumber,
        outcome.kind,
        outcome.kind === "transaction" ? "" : outcome.code,
      ]),
    ).toEqual([
      [7, "transaction", ""],
      [8, "error", "invalid_date"],
      [9, "error", "invalid_amount"],
      [10, "error", "invalid_amount"],
      [11, "error", "currency_mismatch"],
      [12, "error", "invalid_currency"],
      [13, "skipped", "zero_amount"],
    ]);
  });

  it("reads the real layout: G is a magnitude, the sign and the amount come from E", () => {
    const rows = transactions(
      parseSheet(
        privatXlsx([
          privatRow("28.11.2026 04:48:35", "Округлення", -1, { foreignAmount: 1 }),
          privatRow("27.11.2026 04:55:41", "Переказ", 2200, { foreignAmount: 2211.06 }),
          privatRow("20.11.2026 12:00:00", "Budapest", -395, {
            foreignAmount: 2940,
            foreignCurrency: "HUF",
          }),
        ]),
      ),
    );

    expect(rows.map((row) => [row.amount, row.currency, row.settlementAmount])).toEqual([
      ["-1.00", "UAH", "-1.00"],
      ["2200.00", "UAH", "2200.00"],
      ["-2940.00", "HUF", "-395.00"],
    ]);
  });

  it("does not hide a bad date in the middle of the table as a total row", () => {
    const outcomes = parseSheet(
      privatXlsx([
        privatRow("03.11.2026 14:05:09", "a", "-1.00"),
        ["Итого", null, null, "x", "-1.00", "UAH"],
        privatRow("04.11.2026 14:05:09", "b", "-2.00"),
      ]),
    );

    expect(outcomes.map((outcome) => outcome.kind)).toEqual([
      "transaction",
      "error",
      "transaction",
    ]);
  });

  it("ignores blank rows inside the table", () => {
    const outcomes = parseSheet(
      privatXlsx([
        privatRow("03.11.2026 14:05:09", "a", "-1.00"),
        [null],
        privatRow("04.11.2026 14:05:09", "b", "-2.00"),
      ]),
    );

    expect(outcomes).toHaveLength(2);
  });

  it("finds the header in the Ukrainian layout too", () => {
    const bytes = buildXlsx([
      [
        "Дата",
        "Категорія",
        "Картка",
        "Опис операції",
        "Сума в валюті картки",
        "Валюта картки",
        "Сума в валюті транзакції",
        "Валюта транзакції",
        "Залишок після операції",
      ],
      privatRow("03.11.2026 14:05:09", "Кава", "-40.00"),
    ]);

    expect(transactions(parseSheet(bytes))).toHaveLength(1);
  });

  it("fails the file when there is no header", () => {
    expect(() => parseSheet(buildXlsx([["something"], ["else"]]))).toThrowError(StatementFileError);
  });

  it("reads the same layout saved as CSV", () => {
    const csv = Buffer.from(
      "ПриватБанк\nДата;Категория;Карта;Описание операции;Сумма в валюте карты;Валюта карты;Сумма в валюте транзакции;Валюта транзакции;Остаток после операции\n" +
        '03.11.2026 14:05:09;Продукты;5168********1234;"АТБ, Київ";-125,50;UAH;-125,50;UAH;874,50\n',
    );

    expect(
      transactions(privatbankParser.parse(readCsv(csv).grid, { walletCurrency: "UAH" }))[0],
    ).toMatchObject({
      amount: "-125.50",
      description: "АТБ, Київ",
    });
  });
});

const parseRevolut = (lines: string[], walletCurrency = "EUR") =>
  revolutParser.parse(readCsv(revolutCsv(lines)).grid, { walletCurrency });

describe("Revolut parser", () => {
  it("imports COMPLETED rows by their completed date", () => {
    const outcomes = parseRevolut([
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
        "TOPUP",
        "2026-11-05 10:00:00",
        "2026-11-05 10:00:05",
        "Top-up by *1234",
        "100.00",
        "0.00",
        "EUR",
        "COMPLETED",
        "1095.50",
      ),
    ]);

    expect(transactions(outcomes)).toEqual([
      {
        occurredAt: new Date("2026-11-04T06:30:00.000Z"),
        amount: "-4.50",
        currency: "EUR",
        settlementAmount: "-4.50",
        description: "Starbucks",
      },
      {
        occurredAt: new Date("2026-11-05T08:00:05.000Z"),
        amount: "100.00",
        currency: "EUR",
        settlementAmount: "100.00",
        description: "Top-up by *1234",
      },
    ]);

    expect(outcomes.map((outcome) => outcome.rowNumber)).toEqual([2, 3]);
  });

  it("skips pending, reverted and declined rows and says why", () => {
    const outcomes = parseRevolut([
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "",
        "Pending shop",
        "-1.00",
        "0.00",
        "EUR",
        "PENDING",
        "",
      ),
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "2026-11-03 09:00:00",
        "Reverted shop",
        "-2.00",
        "0.00",
        "EUR",
        "REVERTED",
        "",
      ),
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "",
        "Declined shop",
        "-3.00",
        "0.00",
        "EUR",
        "DECLINED",
        "",
      ),
    ]);

    expect(
      outcomes.map((outcome) => (outcome.kind === "skipped" ? outcome.code : outcome.kind)),
    ).toEqual(["state_pending", "state_reverted", "state_declined"]);
  });

  it("charges the fee on top of the amount", () => {
    const [row] = transactions(
      parseRevolut([
        revolutLine(
          "EXCHANGE",
          "2026-11-07 10:00:00",
          "2026-11-07 10:00:00",
          "Exchange",
          "-100.00",
          "0.50",
          "EUR",
          "COMPLETED",
          "900",
        ),
      ]),
    );

    expect(row?.amount).toBe("-100.50");
  });

  it("falls back to the type for an empty description", () => {
    const [row] = transactions(
      parseRevolut([
        revolutLine(
          "FEE",
          "2026-11-07 10:00:00",
          "2026-11-07 10:00:00",
          "",
          "-1.00",
          "0.00",
          "EUR",
          "COMPLETED",
          "",
        ),
      ]),
    );

    expect(row?.description).toBe("FEE");
  });

  it("reports rows in another currency than the wallet's", () => {
    const [outcome] = parseRevolut([
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "2026-11-03 09:00:00",
        "x",
        "-1.00",
        "0.00",
        "USD",
        "COMPLETED",
        "",
      ),
    ]);

    expect(outcome).toMatchObject({ kind: "error", code: "currency_mismatch" });
  });

  it("reports a COMPLETED row without a completed date", () => {
    const [outcome] = parseRevolut([
      revolutLine(
        "CARD_PAYMENT",
        "2026-11-03 09:00:00",
        "",
        "x",
        "-1.00",
        "0.00",
        "EUR",
        "COMPLETED",
        "",
      ),
    ]);

    expect(outcome).toMatchObject({ kind: "error", code: "invalid_date" });
  });

  it("accepts translated column names (the order is what counts)", () => {
    const csv = Buffer.from(
      "Тип,Продукт,Дата начала,Дата завершения,Описание,Сумма,Комиссия,Валюта,Статус,Баланс\n" +
        "CARD_PAYMENT,Current,2026-11-03 09:00:00,2026-11-03 09:00:00,Shop,-1.00,0.00,EUR,COMPLETED,10\n",
    );

    expect(
      transactions(revolutParser.parse(readCsv(csv).grid, { walletCurrency: "EUR" })),
    ).toHaveLength(1);
  });

  it("fails the file when the header is not a Revolut one", () => {
    expect(() =>
      revolutParser.parse(readCsv(Buffer.from("a,b,c\n1,2,3\n")).grid, { walletCurrency: "EUR" }),
    ).toThrowError(StatementFileError);
  });

  it("reads an XLSX with the same columns", () => {
    const grid = readXlsx(
      buildXlsx([
        [
          "Type",
          "Product",
          "Started Date",
          "Completed Date",
          "Description",
          "Amount",
          "Fee",
          "Currency",
          "State",
          "Balance",
        ],
        [
          "CARD_PAYMENT",
          "Current",
          "2026-11-03 09:00:00",
          "2026-11-03 09:00:00",
          "Shop",
          -1.5,
          0,
          "EUR",
          "COMPLETED",
          10,
        ],
      ]),
    );

    expect(transactions(revolutParser.parse(grid, { walletCurrency: "EUR" }))[0]?.amount).toBe(
      "-1.50",
    );
  });
});

const mapping = (overrides: Record<string, unknown> = {}): GenericMapping =>
  genericMappingSchema.parse({
    date: "Date",
    date_format: "ISO",
    description: "Note",
    amount: "Sum",
    ...overrides,
  });

const parseGeneric = (
  csv: string,
  overrides: Record<string, unknown> = {},
  walletCurrency = "UAH",
) =>
  createGenericParser(mapping(overrides)).parse(readCsv(Buffer.from(csv)).grid, {
    walletCurrency,
  });

describe("generic parser", () => {
  it("maps columns by header name, case and spacing ignored", () => {
    const outcomes = parseGeneric("date ,note,SUM\n2026-11-03 10:00:00,Coffee,-45.5\n", {
      date: " Date",
    });

    expect(transactions(outcomes)[0]).toEqual({
      occurredAt: new Date("2026-11-03T08:00:00.000Z"),
      amount: "-45.50",
      currency: "UAH",
      settlementAmount: "-45.50",
      description: "Coffee",
    });
  });

  it("maps columns by position, with no header row", () => {
    const outcomes = parseGeneric("2026-11-03,Coffee,-45.5\n", {
      header_row: 0,
      date: 1,
      description: 2,
      amount: 3,
    });

    expect(transactions(outcomes)).toHaveLength(1);
    expect(outcomes[0]?.rowNumber).toBe(1);
  });

  it("reads a debit and a credit column", () => {
    const outcomes = parseGeneric(
      "Date,Note,Out,In\n2026-11-03,a,10.00,\n2026-11-04,b,,20.00\n2026-11-05,c,1,2\n2026-11-06,d,,\n",
      {
        amount: undefined,
        debit: "Out",
        credit: "In",
      },
    );

    expect(transactions(outcomes).map((row) => row.amount)).toEqual(["-10.00", "20.00"]);

    expect(
      outcomes.slice(2).map((outcome) => (outcome.kind === "error" ? outcome.code : outcome.kind)),
    ).toEqual(["invalid_amount", "invalid_amount"]);
  });

  it("can invert a sign convention that lists expenses as positive", () => {
    expect(
      transactions(parseGeneric("Date,Note,Sum\n2026-11-03,a,10.00\n", { invert_sign: true }))[0]
        ?.amount,
    ).toBe("-10.00");
  });

  it("reads a separate time column and a date format with dots, in another time zone", () => {
    const outcomes = parseGeneric('Date,Time,Note,Sum\n03.11.2026,14:05,Coffee,"-45,50"\n', {
      time: "Time",
      date_format: "DD.MM.YYYY",
      time_zone: "UTC",
    });

    expect(transactions(outcomes)[0]).toMatchObject({
      amount: "-45.50",
      occurredAt: new Date("2026-11-03T14:05:00.000Z"),
    });
  });

  it("takes the bank's id when mapped", () => {
    expect(
      transactions(
        parseGeneric("Date,Note,Sum,Id\n2026-11-03,a,-1,TX-9\n", { external_id: "Id" }),
      )[0]?.providerTransactionId,
    ).toBe("TX-9");
  });

  it("needs the charged amount for a row in another currency", () => {
    const outcomes = parseGeneric(
      "Date,Note,Sum,Cur,Charged\n2026-11-03,a,-10,USD,-410.50\n2026-11-04,b,-10,USD,\n2026-11-05,c,-10,PLN,-100\n",
      {
        currency: "Cur",
        settlement_amount: "Charged",
      },
    );

    expect(
      outcomes.map((outcome) => (outcome.kind === "error" ? outcome.code : outcome.kind)),
    ).toEqual(["transaction", "settlement_required", "transaction"]);

    expect(transactions(outcomes)[0]).toMatchObject({
      amount: "-10.00",
      currency: "USD",
      settlementAmount: "-410.50",
    });
  });

  it("fails the file when a mapped column is not in the header", () => {
    expect(() => parseGeneric("Date,Note,Sum\n", { amount: "Total" })).toThrowError(/Total/);
  });

  it("fails the file when the header row is not there", () => {
    expect(() => parseGeneric("", { header_row: 1 })).toThrowError(StatementFileError);
  });

  it("validates the mapping itself", () => {
    const base = { date: "Date", date_format: "ISO" };

    expect(genericMappingSchema.safeParse({ ...base }).success).toBe(false);

    expect(
      genericMappingSchema.safeParse({ ...base, amount: "A", debit: "D", credit: "C" }).success,
    ).toBe(false);

    expect(genericMappingSchema.safeParse({ ...base, debit: "D" }).success).toBe(false);

    expect(
      genericMappingSchema.safeParse({ ...base, amount: "A", invert_sign: true }).success,
    ).toBe(true);

    expect(
      genericMappingSchema.safeParse({ ...base, debit: "D", credit: "C", invert_sign: true })
        .success,
    ).toBe(false);

    expect(genericMappingSchema.safeParse({ ...base, amount: "A", header_row: 0 }).success).toBe(
      false,
    );

    expect(
      genericMappingSchema.safeParse({ date: 1, date_format: "ISO", amount: 2, header_row: 0 })
        .success,
    ).toBe(true);

    expect(
      genericMappingSchema.safeParse({ ...base, amount: "A", time_zone: "+03:00" }).success,
    ).toBe(false);

    expect(genericMappingSchema.safeParse({ ...base, amount: "A", unknown: 1 }).success).toBe(
      false,
    );

    expect(
      genericMappingSchema.safeParse({ ...base, amount: "A", date_format: "dd-mm" }).success,
    ).toBe(false);
  });
});
