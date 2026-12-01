import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const CATEGORY_KINDS = ["income", "expense"] as const;

/**
 * Two kinds of rows share this table:
 * - system categories: no owner, a stable `slug` (translated by the client,
 *   used later by MCC mapping and the LLM), seeded by a migration;
 * - user categories: an owner and a `name`.
 */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    slug: text("slug"),
    name: text("name"),
    // Lowercased, whitespace-collapsed name, computed in the application so
    // uniqueness does not depend on the database locale.
    normalizedName: text("normalized_name"),
    kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("categories_slug_unique").on(t.slug),
    uniqueIndex("categories_user_kind_name_unique").on(t.userId, t.kind, t.normalizedName),
    index("categories_user_id_idx").on(t.userId),
    check("categories_kind_valid", sql`${t.kind} IN ('income', 'expense')`),
    check(
      "categories_system_or_user",
      sql`(${t.userId} IS NULL AND ${t.slug} IS NOT NULL AND ${t.name} IS NULL AND ${t.normalizedName} IS NULL)
        OR (${t.userId} IS NOT NULL AND ${t.slug} IS NULL AND ${t.name} IS NOT NULL AND ${t.normalizedName} IS NOT NULL)`,
    ),
  ],
);

export type CategoryRow = typeof categories.$inferSelect;
