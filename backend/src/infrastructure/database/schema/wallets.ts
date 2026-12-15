import { sql } from "drizzle-orm";
import {
  char,
  check,
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./users.js";

export const WALLET_TYPES = ["bank_card", "cash", "ewallet"] as const;

/** A jar is a Monobank savings jar kept as its own wallet; everything else is a regular wallet. */
export const WALLET_KINDS = ["regular", "jar"] as const;

export const WALLET_SOURCES = ["manual", "monobank"] as const;

/**
 * A wallet's balance is not stored: it is the initial balance plus the
 * settlement amounts of its transactions. See docs/phase-1-wallets-transactions.md.
 */
export const wallets = pgTable(
  "wallets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: WALLET_TYPES }).notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    initialBalance: numeric("initial_balance", { precision: 14, scale: 2 }).notNull().default("0"),
    source: text("source", { enum: WALLET_SOURCES }).notNull().default("manual"),
    kind: text("kind", { enum: WALLET_KINDS }).notNull().default("regular"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Target of the transactions foreign key: it ties a transaction to its
    // wallet's owner and currency.
    unique("wallets_id_user_currency_unique").on(t.id, t.userId, t.currency),
    index("wallets_user_id_idx").on(t.userId),
    check("wallets_type_valid", sql`${t.type} IN ('bank_card', 'cash', 'ewallet')`),
    check("wallets_source_valid", sql`${t.source} IN ('manual', 'monobank')`),
    check("wallets_kind_valid", sql`${t.kind} IN ('regular', 'jar')`),
    check("wallets_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
);

export type WalletRow = typeof wallets.$inferSelect;
export type NewWalletRow = typeof wallets.$inferInsert;
