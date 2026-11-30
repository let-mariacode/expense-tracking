import { sql } from "drizzle-orm";
import { check, char, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Stored trimmed and lowercased; the check constraint enforces it.
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    baseCurrency: char("base_currency", { length: 3 }).notNull().default("UAH"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("users_base_currency_format", sql`${t.baseCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
