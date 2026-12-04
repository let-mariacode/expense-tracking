import { describe, expect, it } from "vitest";
import { dedupFingerprint, fingerprintStatement } from "./fingerprint.js";
import type { NormalizedTransaction } from "./types.js";

const WALLET = "11111111-1111-4111-8111-111111111111";

const tx = (overrides: Partial<NormalizedTransaction> = {}): NormalizedTransaction => ({
  occurredAt: new Date("2026-11-03T12:05:09.000Z"),
  amount: "-125.50",
  currency: "UAH",
  settlementAmount: "-125.50",
  description: "Покупка: АТБ",
  ...overrides,
});

describe("dedupFingerprint", () => {
  it("is 64 lowercase hex characters", () => {
    expect(dedupFingerprint(WALLET, tx(), 0)).toMatch(/^[0-9a-f]{64}$/);
  });

  // This pins the v1 contract. If this test has to change, stored keys no longer match
  // new ones and every statement would be imported again: add a version, do not edit v1.
  it("keeps the v1 canonical form", () => {
    expect(dedupFingerprint(WALLET, tx(), 0)).toBe(
      "e9ca945c453db410a221e1c563ea1e9e7626a579a3e6a081cd0b992c7df0a3d5",
    );
    expect(dedupFingerprint(WALLET, tx({ providerTransactionId: "A-1" }), 0)).toBe(
      "eced8dfd97b2b9fde7fe03fd6db0b263339cdfbd8f591a9f90a56c8293e81046",
    );
  });

  it("ignores case, extra spaces and Unicode form in the description", () => {
    expect(dedupFingerprint(WALLET, tx({ description: "  ПОКУПКА:   атб\n" }), 0)).toBe(
      dedupFingerprint(WALLET, tx(), 0),
    );
    expect(dedupFingerprint(WALLET, tx({ description: "é" }), 0)).toBe(
      dedupFingerprint(WALLET, tx({ description: "é" }), 0),
    );
  });

  it.each([
    ["time", { occurredAt: new Date("2026-11-03T12:05:10.000Z") }],
    ["amount", { amount: "-125.51" }],
    ["currency", { currency: "USD" }],
    ["description", { description: "Покупка: Сільпо" }],
  ] as const)("changes with the %s", (_name, change) => {
    expect(dedupFingerprint(WALLET, tx(change), 0)).not.toBe(dedupFingerprint(WALLET, tx(), 0));
  });

  it("changes with the wallet and the occurrence index", () => {
    expect(dedupFingerprint("22222222-2222-4222-8222-222222222222", tx(), 0)).not.toBe(
      dedupFingerprint(WALLET, tx(), 0),
    );
    expect(dedupFingerprint(WALLET, tx(), 1)).not.toBe(dedupFingerprint(WALLET, tx(), 0));
  });

  it("does not depend on the settlement amount", () => {
    expect(dedupFingerprint(WALLET, tx({ settlementAmount: "-999.00" }), 0)).toBe(
      dedupFingerprint(WALLET, tx(), 0),
    );
  });

  it("uses only the wallet and the bank id when there is one", () => {
    const a = tx({ providerTransactionId: "A-1" });
    const b = tx({
      providerTransactionId: "A-1",
      amount: "-1.00",
      description: "other",
      occurredAt: new Date(0),
    });

    expect(dedupFingerprint(WALLET, a, 0)).toBe(dedupFingerprint(WALLET, b, 3));
    expect(dedupFingerprint(WALLET, tx({ providerTransactionId: "A-2" }), 0)).not.toBe(
      dedupFingerprint(WALLET, a, 0),
    );
    expect(dedupFingerprint("22222222-2222-4222-8222-222222222222", a, 0)).not.toBe(
      dedupFingerprint(WALLET, a, 0),
    );
  });

  it("cannot be confused by values that run into each other", () => {
    const first = dedupFingerprint(WALLET, tx({ currency: "UAH", description: "x" }), 0);
    const second = dedupFingerprint(WALLET, tx({ currency: "UAH", description: 'x","0' }), 0);

    expect(first).not.toBe(second);
  });
});

describe("fingerprintStatement", () => {
  it("numbers identical rows so real repeated purchases stay apart", () => {
    const keys = fingerprintStatement(WALLET, [tx(), tx(), tx({ amount: "-1.00" }), tx()]);

    expect(new Set(keys).size).toBe(4);
    expect(keys[0]).toBe(dedupFingerprint(WALLET, tx(), 0));
    expect(keys[1]).toBe(dedupFingerprint(WALLET, tx(), 1));
    expect(keys[3]).toBe(dedupFingerprint(WALLET, tx(), 2));
  });

  it("gives the same keys when the same statement is read again", () => {
    const rows = [tx(), tx(), tx({ amount: "-1.00" })];

    expect(fingerprintStatement(WALLET, rows)).toEqual(fingerprintStatement(WALLET, rows));
  });

  it("matches the rows an overlapping statement shares with this one", () => {
    const first = fingerprintStatement(WALLET, [tx(), tx(), tx({ amount: "-1.00" })]);
    const overlapping = fingerprintStatement(WALLET, [tx(), tx({ amount: "-1.00" })]);

    expect(first).toContain(overlapping[0]);
    expect(first).toContain(overlapping[1]);
  });

  it("gives rows with the same bank id the same key", () => {
    const keys = fingerprintStatement(WALLET, [
      tx({ providerTransactionId: "A" }),
      tx({ providerTransactionId: "A" }),
    ]);

    expect(keys[0]).toBe(keys[1]);
  });
});
