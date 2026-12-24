import { and, eq, gt, lte } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import { passwordResetTokens } from "../../infrastructure/database/schema/index.js";

export function createPasswordResetRepository(db: Database) {
  return {
    async insert(values: { userId: string; tokenHash: string; expiresAt: Date }): Promise<void> {
      await db.insert(passwordResetTokens).values(values);
    },

    /** Takes a live token out of the table: of two requests with it, only one gets the user. */
    async consume(tokenHash: string, at: Date): Promise<string | undefined> {
      const [row] = await db
        .delete(passwordResetTokens)
        .where(
          and(eq(passwordResetTokens.tokenHash, tokenHash), gt(passwordResetTokens.expiresAt, at)),
        )
        .returning({ userId: passwordResetTokens.userId });

      return row?.userId;
    },

    async deleteExpired(at: Date): Promise<void> {
      await db.delete(passwordResetTokens).where(lte(passwordResetTokens.expiresAt, at));
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId));
    },
  };
}
