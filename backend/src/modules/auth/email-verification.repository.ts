import { and, eq, gt, lte } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import { emailVerificationTokens } from "../../infrastructure/database/schema/index.js";

export function createEmailVerificationRepository(db: Database) {
  return {
    async insert(values: {
      userId: string;
      email: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      await db.insert(emailVerificationTokens).values(values);
    },

    /** Takes a live token out of the table, so that it works once. */
    async consume(
      tokenHash: string,
      at: Date,
    ): Promise<{ userId: string; email: string } | undefined> {
      const [row] = await db
        .delete(emailVerificationTokens)
        .where(
          and(
            eq(emailVerificationTokens.tokenHash, tokenHash),
            gt(emailVerificationTokens.expiresAt, at),
          ),
        )
        .returning({
          userId: emailVerificationTokens.userId,
          email: emailVerificationTokens.email,
        });

      return row;
    },

    async deleteExpired(at: Date): Promise<void> {
      await db.delete(emailVerificationTokens).where(lte(emailVerificationTokens.expiresAt, at));
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await db.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId));
    },
  };
}
