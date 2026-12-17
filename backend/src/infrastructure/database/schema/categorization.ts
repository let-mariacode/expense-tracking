import { sql } from "drizzle-orm";
import { check, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { categories, CATEGORY_KINDS } from "./categories.js";
import { users } from "./users.js";

const instant = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const merchantRules = pgTable(
  "merchant_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantKey: text("merchant_key").notNull(),
    kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    createdAt: instant("created_at"),
    updatedAt: instant("updated_at"),
  },
  (t) => [
    uniqueIndex("merchant_rules_user_merchant_unique").on(t.userId, t.merchantKey, t.kind),
    check("merchant_rules_kind_valid", sql`${t.kind} IN ('income', 'expense')`),
  ],
);

export const merchantCache = pgTable(
  "merchant_cache",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    merchantKey: text("merchant_key").notNull(),
    kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    merchantName: text("merchant_name"),
    provider: text("provider").notNull(),
    createdAt: instant("created_at"),
  },
  (t) => [
    uniqueIndex("merchant_cache_user_merchant_unique").on(t.userId, t.merchantKey, t.kind),
    check("merchant_cache_kind_valid", sql`${t.kind} IN ('income', 'expense')`),
  ],
);

export type MerchantRuleRow = typeof merchantRules.$inferSelect;
