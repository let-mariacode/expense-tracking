import { describe, expect, it } from "vitest";

import { merchantFlag, type FlagInput } from "./flags.js";

const input = (patch: Partial<FlagInput>): FlagInput => ({
  merchantKey: "silpo",
  mcc: "5411",
  merchantName: null,
  source: "monobank",
  settlementAmount: "-100.00",
  ...patch,
});

describe("merchantFlag", () => {
  it.each([
    "5961",
    "5962",
    "5964",
    "5965",
    "5966",
    "5967",
    "5968",
    "5969",
    "5815",
    "5816",
    "5817",
    "5818",
    "5262",
  ])("marks MCC %s as an online store", (mcc) => {
    expect(merchantFlag(input({ mcc }))).toBe("online_store");
  });

  it.each(["5960", "5963", "5970", "5814", "5819", "5411", "5263", "5299"])(
    "does not mark MCC %s",
    (mcc) => {
      expect(merchantFlag(input({ mcc }))).toBe("none");
    },
  );

  it.each([
    "rozetka",
    "rozetka.com.ua",
    "prom.ua",
    "prom ua shop",
    "aliexpress",
    "amazon marketplace",
    "amazon",
  ])("marks the marketplace %s even without an MCC", (merchantKey) => {
    expect(merchantFlag(input({ merchantKey, mcc: null }))).toBe("online_store");
  });

  it("does not take a word that merely contains a marketplace name", () => {
    expect(merchantFlag(input({ merchantKey: "promenade cafe", mcc: "5812" }))).toBe("none");
    expect(merchantFlag(input({ merchantKey: "amazonia grill", mcc: "5812" }))).toBe("none");
  });

  it.each(["liqpay", "liqpay shop", "fondy", "wayforpay", "wayforpay ua"])(
    "marks the aggregator %s as unclear",
    (merchantKey) => {
      expect(merchantFlag(input({ merchantKey, mcc: null }))).toBe("unclear");
    },
  );

  it("marks an aggregator unclear even when it has an ordinary MCC", () => {
    expect(merchantFlag(input({ merchantKey: "liqpay", mcc: "5399" }))).toBe("unclear");
  });

  it("prefers an online MCC over an aggregator name", () => {
    expect(merchantFlag(input({ merchantKey: "liqpay", mcc: "5968" }))).toBe("online_store");
  });

  it("marks a bank row with no MCC and no recognised merchant as unclear", () => {
    expect(merchantFlag(input({ mcc: null, merchantKey: "ivan petrenko" }))).toBe("unclear");
    expect(merchantFlag(input({ mcc: null, merchantKey: "" }))).toBe("unclear");
  });

  it("does not mark a row without an MCC once a merchant has been recognised", () => {
    expect(merchantFlag(input({ mcc: null, merchantName: "Silpo" }))).toBe("none");
  });

  it.each(["uber trip", "netflix subscription", "spotify"])(
    "does not mark %s as unclear: a well-known service",
    (merchantKey) => {
      expect(merchantFlag(input({ mcc: null, merchantKey }))).toBe("none");
    },
  );

  it("matches known services as whole words only", () => {
    expect(merchantFlag(input({ mcc: null, merchantKey: "uberlin kiosk" }))).toBe("unclear");
  });

  it("still marks a known service behind an aggregator as unclear", () => {
    expect(merchantFlag(input({ mcc: null, merchantKey: "liqpay uber" }))).toBe("unclear");
  });

  it("does not apply the no-MCC rule to rows the user typed in", () => {
    expect(merchantFlag(input({ mcc: null, source: "manual", merchantKey: "coffee" }))).toBe(
      "none",
    );
  });

  it("still applies the name rules to manual rows", () => {
    expect(merchantFlag(input({ mcc: null, source: "manual", merchantKey: "rozetka" }))).toBe(
      "online_store",
    );
  });

  it("only judges money out", () => {
    expect(merchantFlag(input({ settlementAmount: "100.00", mcc: "5968" }))).toBe("none");
    expect(merchantFlag(input({ settlementAmount: "100.00", mcc: null }))).toBe("none");
  });
});
