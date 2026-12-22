import { describe, expect, it } from "vitest";

import { isAmountTooLarge } from "./amount-input.ts";

describe("isAmountTooLarge", () => {
  it.each(["1000000000000", "-1 000 000 000 000,50"])("is true for %j", (input) => {
    expect(isAmountTooLarge(input)).toBe(true);
  });

  it.each(["999999999999.99", "0000000000001", "abc", ""])("is false for %j", (input) => {
    expect(isAmountTooLarge(input)).toBe(false);
  });
});
