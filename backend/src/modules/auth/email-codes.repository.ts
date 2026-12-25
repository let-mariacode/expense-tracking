import { and, eq, lte, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import { emailCodes, type EmailCodeRow } from "../../infrastructure/database/schema/index.js";

export type CodePurpose = EmailCodeRow["purpose"];

export function createEmailCodesRepository(db: Database) {
  return {
    /** A new code replaces the one waiting for the same thing, with its attempts. */
    async put(values: {
      purpose: CodePurpose;
      subject: string;
      email: string;
      userId: string | null;
      codeHash: string;
      expiresAt: Date;
    }): Promise<void> {
      await db
        .insert(emailCodes)
        .values(values)
        .onConflictDoUpdate({
          target: [emailCodes.purpose, emailCodes.subject],
          set: {
            email: values.email,
            userId: values.userId,
            codeHash: values.codeHash,
            expiresAt: values.expiresAt,
            attempts: 0,
            createdAt: sql`now()`,
          },
        });
    },

    /** Locks the row until the transaction ends, so that two guesses cannot share an attempt. */
    async findForUpdate(purpose: CodePurpose, subject: string): Promise<EmailCodeRow | undefined> {
      const [row] = await db
        .select()
        .from(emailCodes)
        .where(and(eq(emailCodes.purpose, purpose), eq(emailCodes.subject, subject)))
        .for("update");

      return row;
    },

    async countAttempt(id: string): Promise<void> {
      await db
        .update(emailCodes)
        .set({ attempts: sql`${emailCodes.attempts} + 1` })
        .where(eq(emailCodes.id, id));
    },

    async delete(purpose: CodePurpose, subject: string): Promise<void> {
      await db
        .delete(emailCodes)
        .where(and(eq(emailCodes.purpose, purpose), eq(emailCodes.subject, subject)));
    },

    async deleteExpired(at: Date): Promise<void> {
      await db.delete(emailCodes).where(lte(emailCodes.expiresAt, at));
    },

    async deleteAllForUser(userId: string): Promise<void> {
      await db.delete(emailCodes).where(eq(emailCodes.userId, userId));
    },
  };
}
