import { and, eq, isNotNull, lt, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  monobankIntegrations,
  users,
  type NewUserRow,
  type UserRow,
} from "../../infrastructure/database/schema/index.js";

export function createUsersRepository(db: Database) {
  return {
    async findByEmail(email: string): Promise<UserRow | undefined> {
      const [row] = await db.select().from(users).where(eq(users.email, email)).limit(1);

      return row;
    },

    async findById(id: string): Promise<UserRow | undefined> {
      const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);

      return row;
    },

    async insert(values: NewUserRow): Promise<UserRow> {
      const [row] = await db.insert(users).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    async delete(id: string): Promise<boolean> {
      const rows = await db.delete(users).where(eq(users.id, id)).returning({ id: users.id });

      return rows.length > 0;
    },

    async purgeDeletedBefore(cutoff: Date): Promise<number> {
      const rows = await db
        .delete(users)
        .where(and(isNotNull(users.deletedAt), lt(users.deletedAt, cutoff)))
        .returning({ id: users.id });

      return rows.length;
    },

    // Every access token signed for an older version stops working.
    async bumpSessionVersion(id: string): Promise<number> {
      const [row] = await db
        .update(users)
        .set({ sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: sql`now()` })
        .where(eq(users.id, id))
        .returning({ sessionVersion: users.sessionVersion });

      if (!row) throw new Error("Update returned no row");

      return row.sessionVersion;
    },

    async deleteBankConnections(userId: string): Promise<void> {
      await db.delete(monobankIntegrations).where(eq(monobankIntegrations.userId, userId));
    },

    async timeZoneExists(name: string): Promise<boolean> {
      const result = (await db.execute(
        sql`SELECT 1 FROM pg_timezone_names WHERE name = ${name} LIMIT 1`,
      )) as unknown as { rows: unknown[] };

      return result.rows.length > 0;
    },

    async update(
      id: string,
      values: {
        baseCurrency?: string;
        timezone?: string;
        aiSuggestions?: boolean;
        aiConsentAt?: Date;
        name?: string | null;
        email?: string;
        passwordHash?: string;
        emailVerifiedAt?: Date | null;
        pendingEmail?: string | null;
        deletedAt?: Date | null;
      },
    ): Promise<UserRow | undefined> {
      const [row] = await db
        .update(users)
        .set({ ...values, updatedAt: sql`now()` })
        .where(eq(users.id, id))
        .returning();

      return row;
    },
  };
}

export type UsersRepository = ReturnType<typeof createUsersRepository>;
