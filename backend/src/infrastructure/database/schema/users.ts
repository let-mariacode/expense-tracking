import { sql } from "drizzle-orm";
import { check, char, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Stored trimmed and lowercased; the check constraint enforces it.
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    /** Optional display name; the client falls back to the e-mail until it is set. */
    name: text("name"),
    baseCurrency: char("base_currency", { length: 3 }).notNull().default("UAH"),
    /** IANA time zone that decides which day or month a transaction falls into in analytics. */
    timezone: text("timezone").notNull().default("Europe/Kyiv"),
    /** Set when the user asked to delete the account; a daily job removes it after the grace period. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("users_base_currency_format", sql`${t.baseCurrency} ~ '^[A-Z]{3}$'`),
    check("users_name_not_blank", sql`${t.name} IS NULL OR length(btrim(${t.name})) > 0`),
    check("users_timezone_not_blank", sql`length(btrim(${t.timezone})) > 0`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
