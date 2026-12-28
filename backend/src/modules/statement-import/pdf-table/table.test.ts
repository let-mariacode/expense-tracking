import { describe, expect, it } from "vitest";

import type { PdfLine } from "../types.js";

import { checkBalances } from "./balance.js";
import { roleOf } from "./header.js";
import { suggestMapping } from "./mapping.js";
import { parseTable } from "./read.js";
import { readTable } from "./table.js";

const lines = (...rows: string[][]): PdfLine[] =>
  rows.map((cells, index) => ({
    page: 1,
    y: 780 - index * 14,
    cells: cells.map((text, column) => ({ text, x0: 40 + column * 90, x1: 110 + column * 90 })),
  }));

function never(): never {
  throw new Error("No mapping was suggested");
}

describe("the header of an unknown statement", () => {
  it.each([
    ["Дата операції", "date"],
    ["Час", "time"],
    ["Призначення платежу", "description"],
    ["Описание", "description"],
    ["Сума списання", "debit"],
    ["Надходження", "credit"],
    ["Сумма в валюте счета", "amount"],
    ["Валюта", "currency"],
    ["Остаток после операции", "balance"],
    ["Kwota", "amount"],
    ["Номер", undefined],
  ])("knows %s", (name, role) => {
    expect(roleOf(name)).toBe(role);
  });

  it("reads separate columns for money out and in, newest first", () => {
    const table = readTable(
      lines(
        ["Дата", "Деталі", "Витрата", "Надходження", "Залишок"],
        ["03.12.26", "Книги", "50,00", "", "1 450,00"],
        ["02.12.26", "Зарплата", "", "600,00", "1 500,00"],
        ["01.12.26", "Кава", "100,00", "", "900,00"],
      ),
    );

    const mapping = suggestMapping(table.grid);

    expect(mapping).toMatchObject({ debit: 3, credit: 4, balance: 5 });

    const outcomes = parseTable(table, mapping ?? never(), { walletCurrency: "UAH" });

    expect(outcomes.map((o) => o.kind === "transaction" && o.transaction.amount)).toEqual([
      "-50.00",
      "600.00",
      "-100.00",
    ]);

    expect(checkBalances(outcomes, "UAH")).toEqual({ checked: 2, mismatches: [] });
  });

  it("takes the operation's amount and the card's from two columns", () => {
    const table = readTable(
      lines(
        ["Date", "Details", "Amount", "Currency", "Card amount"],
        ["12/31/2026", "Hotel", "-10.00", "EUR", "-480.00 ₴"],
      ),
    );

    const mapping = suggestMapping(table.grid) ?? never();

    expect(mapping).toMatchObject({ amount: 3, settlement_amount: 5, date_format: "MM/DD/YYYY" });

    expect(parseTable(table, mapping, { walletCurrency: "UAH" })[0]).toMatchObject({
      transaction: { amount: "-10.00", currency: "EUR", settlementAmount: "-480.00" },
    });
  });

  it("does not book another currency's sign as the wallet's money", () => {
    const table = readTable(lines(["Date", "Amount"], ["01.12.2026", "-10.00 $"]));

    const [row] = parseTable(table, suggestMapping(table.grid) ?? never(), {
      walletCurrency: "UAH",
    });

    expect(row).toMatchObject({ kind: "error", code: "invalid_amount" });
  });

  it("leaves out text far below the last operation", () => {
    const rows = lines(["Date", "Details", "Amount"], ["01.12.2026", "Coffee", "-1.00"]);

    const footer = { page: 1, y: 100, cells: [{ text: "Page 1", x0: 130, x1: 180 }] };

    expect(readTable([...rows, footer]).grid[1]).toEqual(["01.12.2026", "Coffee", "-1.00"]);
  });
});
