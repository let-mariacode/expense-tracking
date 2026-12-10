import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { categories } from "./categories.js";
import { transactions } from "./transactions.js";
import { users } from "./users.js";

/**
 * The parts of one purchase (Phase 7). The source transaction stays untouched;
 * its parts are listed here, in the wallet currency, with the same sign as the
 * source. Together they cover the whole settlement amount: the service checks
 * the sum while it holds a lock on the source row.
 *
 * Analytics count these rows instead of the source transaction.
 */
export const transactionSplits = pgTable(
  "transaction_splits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    /** Order shown to the user, 0-based. */
    position: integer("position").notNull(),
    /** Settlement currency of the source, signed like the source. */
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "set null" }),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("transaction_splits_transaction_position_unique").on(t.transactionId, t.position),
    index("transaction_splits_user_idx").on(t.userId),
    index("transaction_splits_category_idx").on(t.categoryId),
    check("transaction_splits_amount_not_zero", sql`${t.amount} <> 0`),
    check("transaction_splits_position_valid", sql`${t.position} >= 0`),
  ],
);

export type TransactionSplitRow = typeof transactionSplits.$inferSelect;
export type NewTransactionSplitRow = typeof transactionSplits.$inferInsert;
