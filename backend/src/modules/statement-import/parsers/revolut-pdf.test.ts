import { describe, expect, it } from "vitest";
import { StatementFileError, type PdfCell, type PdfLine, type RowOutcome } from "../types.js";
import { revolutParser } from "./revolut.parser.js";

/**
 * Lines with the positions of a real Revolut statement (a EUR account, then a GBP account in
 * the same file); names and amounts are invented.
 */
const parse = (lines: PdfLine[], walletCurrency: string) =>
  (revolutParser.parsePdf as NonNullable<typeof revolutParser.parsePdf>)(lines, { walletCurrency });

const cell = (text: string, x0: number, x1 = x0 + text.length * 4): PdfCell => ({ text, x0, x1 });

let page = 1;

const line = (...cells: PdfCell[]): PdfLine => ({ page, cells });

const header = (currency: string) => [
  line(cell(`${currency} Statement`, 418, 556)),
  line(cell("Generated on the 16 Dec 2026", 443, 553)),
];

const tableHeader = (first = "Date", balance = true) =>
  line(
    cell(first, 43, 60),
    cell("Description", 125, 166),
    cell("Money out", 335, 374),
    cell("Money in", 417, 450),
    ...(balance ? [cell("Balance", 526, 556)] : []),
  );

const out = (text: string) => cell(text, 335, 335 + text.length * 4);
const into = (text: string) => cell(text, 417, 417 + text.length * 4);
const balanceCell = (text: string) => cell(text, 556 - text.length * 4, 556);
const detail = (text: string) => cell(text, 125);

const footer = () => [
  line(
    cell("Report lost or stolen card", 85, 178),
    cell("Your deposit is eligible for protection", 188, 549),
  ),
  line(cell("© 2026 Revolut Bank UK Ltd", 40, 143), cell("Page 1 of 3", 514, 556)),
];

function statement(): PdfLine[] {
  page = 1;

  return [
    ...header("EUR"),
    line(
      cell("Balance summary", 40, 138),
      cell("From 1 December 2026 to 16 December 2026", 434, 556),
    ),
    line(cell("Product", 43), cell("Opening balance", 253, 314)),
    line(cell("Account (Current Account)", 43, 140), cell("€64.64", 253, 278)),
    line(cell("Pending from 1 December 2026 to 16 December 2026", 40, 335)),
    tableHeader("Start date", false),
    line(cell("16 Dec 2026", 43, 89), detail("Driver & Vehicle Standards Agency"), out("€27.58")),
    line(detail("Revolut Rate €1.00 = £0.83"), cell("£23.00", 335, 349)),
    line(detail("Card:")),
    line(cell("Account transactions from 1 December 2026 to 16 December 2026", 40, 408)),
    tableHeader(),
    line(cell("1 Dec 2026", 43, 84), detail("Starbucks"), out("€23.33"), balanceCell("€41.31")),
    line(detail("Revolut Rate €1.00 = £0.83 (ECB rate* €1.00 = £0.83)"), cell("£19.40", 335, 349)),
    line(detail("To: Starbucks 24317, Truro")),
    line(detail("Card:")),
    line(
      cell("3 Dec 2026", 43, 84),
      detail("Payment from ANNA B"),
      into("€130.00"),
      balanceCell("€171.31"),
    ),
    line(detail("Reference: Pocket money")),
    line(detail("From: ANNA B")),
    ...footer(),
    ...(() => {
      page = 2;

      return [
        ...header("EUR"),
        tableHeader(),
        line(
          cell("5 Dec 2026", 43, 84),
          detail("Transfer to MISS V"),
          cell("€54.76", 241, 266),
          balanceCell("€116.55"),
        ),
        line(detail("Reference: To Victoria L")),
        line(detail("Fee: €0.54"), cell("€54.22", 335, 349)),
        line(cell("£45.00", 335, 349)),
        line(detail("To: MISS V")),
        line(
          cell("13 Dec 2026", 43, 84),
          detail("Midjourney"),
          out("€11.30"),
          balanceCell("€105.25"),
        ),
        line(detail("Fee: €0.11"), cell("€11.19", 335, 349)),
        line(
          detail("Revolut Rate €1.00 = $1.07 (ECB rate* €1.00 = $1.08)"),
          cell("$12.00", 335, 349),
        ),
        line(detail("To: Midjourney Inc., CA")),
        ...footer(),
      ];
    })(),
    ...(() => {
      page = 3;

      return [
        ...header("GBP"),
        line(cell("Balance summary", 40, 138)),
        line(cell("Account transactions from 1 December 2026 to 16 December 2026", 40, 408)),
        tableHeader(),
        line(cell("6 Dec 2026", 43, 84), detail("Co-op"), out("£10.00"), balanceCell("£5.00")),
        line(detail("To: Co-op Group 160131, Truro")),
        line(cell("Reverted from 1 December 2026 to 16 December 2026", 40, 335)),
        tableHeader("Start date", false),
        line(cell("9 Dec 2026", 43, 84), detail("Meshy"), out("£0.77")),
        ...footer(),
      ];
    })(),
  ];
}

const transactions = (outcomes: RowOutcome[]) =>
  outcomes.flatMap((outcome) => (outcome.kind === "transaction" ? [outcome] : []));

describe("Revolut PDF statement", () => {
  it("reads the account in the wallet currency, with the original currency of card payments", () => {
    const outcomes = parse(statement(), "EUR");

    expect(outcomes.map((outcome) => outcome.kind)).toEqual([
      "skipped",
      "transaction",
      "transaction",
      "transaction",
      "transaction",
    ]);

    const [starbucks, income, transfer, midjourney] = transactions(outcomes);

    expect(starbucks?.transaction).toMatchObject({
      amount: "-19.40",
      currency: "GBP",
      settlementAmount: "-23.33",
      description: "Starbucks",
    });
    expect(starbucks?.transaction.occurredAt.toISOString()).toBe("2026-12-01T12:00:00.000Z");
    expect(starbucks?.balanceAfter).toBe("41.31");

    expect(income?.transaction).toMatchObject({
      amount: "130.00",
      currency: "EUR",
      settlementAmount: "130.00",
      description: "Payment from ANNA B (Pocket money)",
    });

    // The money out figure includes the fee; the original amount is in pounds.
    expect(transfer?.transaction).toMatchObject({
      amount: "-45.00",
      currency: "GBP",
      settlementAmount: "-54.76",
    });
    expect(midjourney?.transaction).toMatchObject({
      amount: "-12.00",
      currency: "USD",
      settlementAmount: "-11.30",
    });
  });

  it("lists pending rows as skipped", () => {
    expect(parse(statement(), "EUR")[0]).toMatchObject({ kind: "skipped", code: "state_pending" });
  });

  it("reads another account of the file when the wallet is in its currency", () => {
    const outcomes = parse(statement(), "GBP");

    expect(outcomes.map((outcome) => outcome.kind)).toEqual(["transaction", "skipped"]);
    expect(outcomes[1]).toMatchObject({ code: "state_reverted" });
    expect(transactions(outcomes)[0]?.transaction).toMatchObject({
      amount: "-10.00",
      currency: "GBP",
      settlementAmount: "-10.00",
    });
  });

  it("refuses a file without a statement in the wallet currency", () => {
    expect(() => parse(statement(), "USD")).toThrow(StatementFileError);
    expect(() => parse(statement(), "USD")).toThrow(/EUR, GBP/);
  });

  it("refuses a PDF that is not a Revolut statement", () => {
    expect(() => parse([line(cell("Hello", 40))], "EUR")).toThrow(
      expect.objectContaining({ code: "layout_not_recognized" }),
    );
  });
});
