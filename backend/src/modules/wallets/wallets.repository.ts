import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  transactions,
  wallets,
  type NewWalletRow,
  type WalletRow,
} from "../../infrastructure/database/schema/index.js";

export type WalletWithBalance = WalletRow & { balance: string };

const owned = (userId: string, id: string) => and(eq(wallets.userId, userId), eq(wallets.id, id));

/** Every method takes the owner's id: there is no unscoped lookup. */
export function createWalletsRepository(db: Database) {
  return {
    async insert(values: NewWalletRow): Promise<WalletRow> {
      const [row] = await db.insert(wallets).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    /** A "share" lock keeps the wallet unchanged until the caller's transaction ends. */
    async findOwned(userId: string, id: string, lock?: "share"): Promise<WalletRow | undefined> {
      const query = db.select().from(wallets).where(owned(userId, id)).limit(1);

      const [row] = await (lock ? query.for(lock) : query);

      return row;
    },

    /**
     * Wallets with their balance: initial balance plus the settlement amounts of
     * the transactions that are not deleted, summed by PostgreSQL in NUMERIC.
     */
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
