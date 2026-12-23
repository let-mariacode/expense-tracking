import { and, asc, eq, isNull, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  transactions,
  users,
  wallets,
  type NewWalletRow,
  type WalletRow,
} from "../../infrastructure/database/schema/index.js";
import { normalizeText } from "../../shared/text/normalize.js";

export type WalletWithBalance = WalletRow & { balance: string };

const owned = (userId: string, id: string) => and(eq(wallets.userId, userId), eq(wallets.id, id));

export function createWalletsRepository(db: Database) {
  return {
    async insert(values: NewWalletRow): Promise<WalletRow> {
      const [row] = await db.insert(wallets).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    /** Holds the account, so that two requests cannot take the same name at once. */
    async lockNames(userId: string): Promise<void> {
      await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, userId))
        .for("no key update");
    },

    /** Names of the user's wallets, archived ones too, as they are compared. */
    async takenNames(userId: string): Promise<Set<string>> {
      const rows = await db
        .select({ name: wallets.name })
        .from(wallets)
        .where(eq(wallets.userId, userId));

      return new Set(rows.map((row) => normalizeText(row.name)));
    },

    async findOwned(
      userId: string,
      id: string,
      lock?: "share" | "no key update",
    ): Promise<WalletRow | undefined> {
      const query = db.select().from(wallets).where(owned(userId, id)).limit(1);

      const [row] = await (lock ? query.for(lock) : query);

      return row;
    },

    async listWithBalance(
      userId: string,
      filter: { id?: string; includeArchived: boolean },
    ): Promise<WalletWithBalance[]> {
      const rows = await db
        .select({
          wallet: wallets,
          balance: sql<string>`(${wallets.initialBalance} + coalesce(sum(${transactions.settlementAmount}), 0))::text`,
        })
        .from(wallets)
        .leftJoin(
          transactions,
          and(eq(transactions.walletId, wallets.id), isNull(transactions.deletedAt)),
        )
        .where(
          and(
            eq(wallets.userId, userId),
            filter.id === undefined ? undefined : eq(wallets.id, filter.id),
            filter.includeArchived ? undefined : isNull(wallets.archivedAt),
          ),
        )
        .groupBy(wallets.id)
        .orderBy(asc(wallets.createdAt), asc(wallets.id));

      return rows.map(({ wallet, balance }) => ({ ...wallet, balance }));
    },

    async update(
      userId: string,
      id: string,
      values: Partial<Pick<WalletRow, "name" | "type" | "initialBalance" | "archivedAt">>,
    ): Promise<void> {
      await db
        .update(wallets)
        .set({ ...values, updatedAt: sql`now()` })
        .where(owned(userId, id));
    },
  };
}
