import { describe, expect, it } from "vitest";

import { passwordSchema } from "../../modules/auth/auth.schemas.js";

describe("passwordSchema", () => {
  it.each(["        ", "\t\t\t\t\t\t\t\t", "aaaaaaaa", "00000000", "password123", "QWERTY123"])(
    "rejects %j",
    (password) => {
      expect(passwordSchema.safeParse(password).success).toBe(false);
    },
  );

  it.each(["correct horse battery", "aaaaaaab", "  spaced phrase  ", "Tr0ub4dor&3"])(
    "accepts %j",
    (password) => {
      expect(passwordSchema.safeParse(password).success).toBe(true);
    },
  );
});
