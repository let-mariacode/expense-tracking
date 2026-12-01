import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import { categories, type CategoryRow } from "../../infrastructure/database/schema/index.js";

/** System categories plus the user's own; nobody else's. */
const visibleTo = (userId: string) => or(isNull(categories.userId), eq(categories.userId, userId));

const owned = (userId: string, id: string) =>
  and(eq(categories.userId, userId), eq(categories.id, id));

export function createCategoriesRepository(db: Database) {
  return {
    listVisible(userId: string): Promise<CategoryRow[]> {
      return db
        .select()
        .from(categories)
        .where(visibleTo(userId))
        .orderBy(asc(categories.createdAt), asc(categories.normalizedName), asc(categories.slug));
    },

    async findVisible(
      userId: string,
      id: string,
      lock?: "share" | "update",
    ): Promise<CategoryRow | undefined> {
      const query = db
        .select()
        .from(categories)
        .where(and(visibleTo(userId), eq(categories.id, id)))
        .limit(1);

      const [row] = await (lock ? query.for(lock) : query);

      return row;
    },

    async insert(values: {
      userId: string;
      name: string;
      normalizedName: string;
      kind: CategoryRow["kind"];
    }): Promise<CategoryRow> {
      const [row] = await db.insert(categories).values(values).returning();

      if (!row) throw new Error("Insert returned no row");

      return row;
    },

    async rename(
      userId: string,
      id: string,
      values: { name: string; normalizedName: string },
    ): Promise<CategoryRow | undefined> {
      const [row] = await db
        .update(categories)
        .set({ ...values, updatedAt: sql`now()` })
        .where(owned(userId, id))
        .returning();

      return row;
    },

    async delete(userId: string, id: string): Promise<void> {
      await db.delete(categories).where(owned(userId, id));
    },
  };
}
