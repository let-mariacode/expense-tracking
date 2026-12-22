import { describe, expect, it } from "vitest";

import { newPasswordSchema } from "./validation.ts";

describe("newPasswordSchema", () => {
  it.each(["        ", "aaaaaaaa", "password123", "QWERTY123"])("rejects %j", (password) => {
    const result = newPasswordSchema.safeParse(password);

    expect(result.error?.issues[0]?.message).toBe("validation.passwordTooWeak");
  });

  it.each(["correct horse battery", "aaaaaaab", "Tr0ub4dor&3"])("accepts %j", (password) => {
    expect(newPasswordSchema.safeParse(password).success).toBe(true);
  });
});
