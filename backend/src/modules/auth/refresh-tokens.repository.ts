import { and, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { refreshTokens, type RefreshTokenRow } from "../../infrastructure/database/schema/index.js";

export function createRefreshTokensRepository(db: Database) {
  return {
    async insert(values: {
      userId: string;
      familyId: string;
      tokenHash: string;
      expiresAt: Date;
    }): Promise<void> {
      await db.insert(refreshTokens).values(values);
    },

    /** Locks the row so concurrent refreshes of the same token run one after another. */
    async findByHashForUpdate(tokenHash: string): Promise<RefreshTokenRow | undefined> {
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1)
        .for("update");

      return row;
    },

    async findByHash(tokenHash: string): Promise<RefreshTokenRow | undefined> {
      const [row] = await db
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1);

      return row;
    },

    async revoke(id: string): Promise<void> {
      await db
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)));
    },

    /** Ends every session of a user (password change, "sign out everywhere"). */
    async revokeAllForUser(userId: string): Promise<void> {
      await db
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
    },

    async revokeFamily(familyId: string): Promise<void> {
      await db
        .update(refreshTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
    },

    /**
     * Deletes refresh tokens that can no longer matter and returns how many
     * rows went. A row is deleted when either:
     * - it expired before `cutoff`, or
     * - its whole family is dead (every token revoked or expired at `now`) and
     *   the latest revocation or expiry in the family is before `cutoff`.
     * Revoked tokens of a live family are kept: presenting one must still
     * trigger reuse detection, which revokes the family.
     */
    async deleteStale(params: { now: Date; cutoff: Date }): Promise<number> {
      const now = sql`${params.now.toISOString()}::timestamptz`;
      const cutoff = sql`${params.cutoff.toISOString()}::timestamptz`;

      const deadFamilies = db
        .select({ familyId: refreshTokens.familyId })
        .from(refreshTokens)
        .groupBy(refreshTokens.familyId)
        .having(
          and(
            sql`bool_and(${refreshTokens.revokedAt} IS NOT NULL OR ${refreshTokens.expiresAt} <= ${now})`,
            sql`max(coalesce(${refreshTokens.revokedAt}, ${refreshTokens.expiresAt})) < ${cutoff}`,
          ),
        );

      const deleted = await db
        .delete(refreshTokens)
        .where(
          or(lt(refreshTokens.expiresAt, cutoff), inArray(refreshTokens.familyId, deadFamilies)),
        )
        .returning({ id: refreshTokens.id });

      return deleted.length;
    },
  };
}
