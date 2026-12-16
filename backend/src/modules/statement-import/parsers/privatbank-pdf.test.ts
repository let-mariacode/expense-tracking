import { describe, expect, it } from "vitest";
import { StatementFileError, type PdfCell, type PdfLine, type RowOutcome } from "../types.js";
import { privatbankParser } from "./privatbank.parser.js";

/**
 * Lines with the positions of a real Privat24 statement (A4, PDF units, 8 units
 * between the date line and the time line). The writer of the other PDF tests
 * has no Cyrillic font, so the lines are built directly instead of through a PDF.
 */
const parse = (pages: PdfLine[][], walletCurrency = "UAH") =>
  (privatbankParser.parsePdf as NonNullable<typeof privatbankParser.parsePdf>)(pages.flat(), {
    walletCurrency,
  });

const transactions = (outcomes: RowOutcome[]) =>
  outcomes.flatMap((outcome) => (outcome.kind === "transaction" ? [outcome] : []));

const CHAR = 4;

const cell = (text: string, x0: number): PdfCell => ({ text, x0, x1: x0 + text.length * CHAR });

/** An amount, right aligned to `edge` like in the table. */
const right = (text: string, edge: number): PdfCell => ({
  text,
  x0: edge - text.length * CHAR,
  x1: edge,
});

/** One page, built top to bottom with a cursor like the real layout. */
class Page {
  private y = 700;
  readonly lines: PdfLine[] = [];

  constructor(
    readonly number: number,
    withTop = true,
  ) {
    if (withTop) {
      this.line(cell("Період: 01.11.2026 — 30.11.2026", 28));
      this.line(cell("Валюта рахунку: UAH", 30), cell("Усього витрат: -43 488,72", 407));
      this.down(20);
    }

    this.line(
      cell("Дата", 46),
      cell("Сума у", 336),
      cell("Сума у", 384),
      cell("Сума", 430),
      cell("Сума", 468),
      cell("Залишок після", 505),
    );
    this.line(
      cell("операції", 40),
      cell("Картка / Рахунок", 108),
      cell("Деталі операції", 231),
      cell("валюті", 336),
      cell("валюті", 385),
      cell("комісій", 427),
      cell("знижок", 465),
      cell("операції", 516),
    );
    this.line(cell("операції", 333), cell("картки", 385));
    this.down(6);
  }

  down(by: number) {
    this.y -= by;

    return this;
  }

  line(...cells: PdfCell[]) {
    this.lines.push({ page: this.number, y: this.y, cells });
    this.y -= 8;

    return this;
  }

  /** A description line of its own. */
  desc(text: string) {
    return this.line(cell(text, 200));
  }

  /**
   * A row: the date line and the time line. `onDate` / `onTime` is description text on
   * those lines; `moneyOnTime` puts the card money on the time line, as the real file
   * does when the description is wrapped.
   */
  row(
    date: string,
    time: string,
    currency: string,
    amounts: { operation: string; card: string; fee: string; balance: string },
    options: { onDate?: string; onTime?: string; moneyOnTime?: boolean } = {},
  ) {
    const operation = right(amounts.operation, 368);
    const card = right(amounts.card, 416);
    const rest = [right(amounts.fee, 454), right("0,00", 492), right(amounts.balance, 562)];
    const text = (value: string | undefined) => (value ? [cell(value, 200)] : []);

    if (options.moneyOnTime) {
      this.line(cell(date, 33), ...text(options.onDate), operation);
      this.line(cell(time, 33), ...text(options.onTime), cell(currency, 351), card, ...rest);
    } else {
      this.line(cell(date, 33), ...text(options.onDate), operation, card, ...rest);
      this.line(cell(time, 33), ...text(options.onTime), cell(currency, 351));
    }

    return this;
  }
}

const money = (operation: string, card: string, fee: string, balance: string) => ({
  operation,
  card,
  fee,
  balance,
});

describe("PrivatBank PDF parser", () => {
  const page1 = new Page(1)
    // A description above the date line, the money centred in the row.
    .desc("Одяг та взуття, УКРАЇНА,")
    .down(24)
    .row("27.11.2026", "14:45", "UAH", money("-2 108,00", "-2 108,00", "0,00", "21,00"))
    .down(6)
    // Description on both lines and one more line under them; the next row's description
    // follows 14 units below: only the first of the two goes on from the row above.
    .row("27.11.2026", "01:39", "UAH", money("2 200,00", "2 189,00", "11,00", "2 230,00"), {
      onDate: "Зарахування, УКРАЇНА,",
      onTime: "термінал E8582757, адреса",
      moneyOnTime: true,
    })
    .desc("терміналу -")
    .down(6)
    .desc("Ресторани, кафе, бари,")
    .down(24)
    .row("23.11.2026", "15:51", "UAH", money("-42,00", "-42,00", "0,00", "358,00"))
    .down(44)
    // No description at all; the fee is inside the card amount.
    .row("23.11.2026", "20:49", "UAH", money("-204,00", "-204,00", "4,00", "154,00")).lines;

  const page2 = new Page(2)
    // The description is wrapped over two lines at the top of the page.
    .desc("Duty Free, СПОЛУЧЕНЕ")
    .desc("КОРОЛIВСТВО")
    .down(10)
    .row("22.11.2026", "10:20", "EUR", money("-4,50", "-226,13", "0,00", "5 713,87"))
    .down(6)
    // An incoming transfer: the card amount is without the fee.
    .desc("Зарахування переказу,")
    .down(24)
    .row("27.11.2026", "04:55", "UAH", money("2 211,06", "2 200,00", "11,06", "26 429,00"))
    .down(40)
    // The text under the table.
    .line(cell("Довідка видана для пред'явлення за місцем вимоги", 28)).lines;

  it("reads the rows of a statement over two pages, with the description put back together", async () => {
    const outcomes = parse([page1, page2]);

    expect(outcomes.map((outcome) => outcome.kind)).toEqual(Array(6).fill("transaction"));

    const rows = transactions(outcomes);

    expect(rows.map((item) => item.transaction.description)).toEqual([
      "Одяг та взуття, УКРАЇНА",
      "Зарахування, УКРАЇНА, термінал E8582757, адреса терміналу -",
      "Ресторани, кафе, бари",
      "",
      "Duty Free, СПОЛУЧЕНЕ КОРОЛIВСТВО",
      "Зарахування переказу",
    ]);

    expect(rows.map((item) => item.balanceAfter)).toEqual([
      "21",
      "2230",
      "358",
      "154",
      "5713.87",
      "26429",
    ]);
  });

  it("takes the card amount, the original amount of a foreign payment and Kyiv time", async () => {
    const rows = transactions(parse([page1, page2])).map((item) => item.transaction);

    // 14:45 in Kyiv in November is UTC+2.
    expect(rows[0]).toMatchObject({
      occurredAt: new Date("2026-11-27T12:45:00.000Z"),
      amount: "-2108.00",
      currency: "UAH",
      settlementAmount: "-2108.00",
    });

    // The fee is inside the card amount.
    expect(rows[3]).toMatchObject({ amount: "-204.00", settlementAmount: "-204.00" });

    expect(rows[4]).toMatchObject({
      amount: "-4.50",
      currency: "EUR",
      settlementAmount: "-226.13",
    });

    // The operation amount of an incoming transfer is before the fee: the card amount counts.
    expect(rows[5]).toMatchObject({
      amount: "2200.00",
      currency: "UAH",
      settlementAmount: "2200.00",
    });
  });

  it("refuses the one page summary that has no table", () => {
    const summary: PdfLine[] = [
      { page: 1, y: 700, cells: [cell("Найменування довідки: Виписка по картці", 28)] },
      { page: 1, y: 600, cells: [cell("Жовтень, 2026", 40), cell("5 451,35", 200)] },
    ];

    expect(() => parse([summary])).toThrow(StatementFileError);
    expect(() => parse([summary])).toThrow(/Довідка/);
    expect(() => parse([[]])).toThrow(StatementFileError);
  });

  it("is an error row, not a guess, when a row has no time", () => {
    const page = new Page(1);

    page.line(cell("27.11.2026", 33), right("-1,00", 368), right("-1,00", 416));
    page.line(cell("UAH", 351));

    expect(parse([page.lines])[0]).toMatchObject({ kind: "error", code: "invalid_date" });
  });
});
