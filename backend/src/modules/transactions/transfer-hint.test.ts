import { describe, expect, it } from "vitest";

import { looksLikeTransfer } from "./transfer-hint.js";

const row = (
  mcc: string | null,
  originalMcc: string | null = null,
  link: string | null = null,
) => ({
  mcc,
  originalMcc,
  transferTransactionId: link,
});

describe("looksLikeTransfer", () => {
  it("recognizes transfer, top-up and cash codes", () => {
    for (const code of ["4829", "6010", "6011", "6012", "6051", "6538", "6540"]) {
      expect(looksLikeTransfer(row(code))).toBe(true);
    }
  });

  it("reads the original code when the bank re-coded the operation", () => {
    expect(looksLikeTransfer(row("5411", "4829"))).toBe(true);
    expect(looksLikeTransfer(row("4829", "5411"))).toBe(true);
  });

  it("ignores ordinary purchases and rows without codes", () => {
    expect(looksLikeTransfer(row("5411", "5411"))).toBe(false);
    expect(looksLikeTransfer(row(null))).toBe(false);
  });

  it("stops hinting once the transaction is linked", () => {
    expect(looksLikeTransfer(row("4829", null, "other"))).toBe(false);
  });
});
