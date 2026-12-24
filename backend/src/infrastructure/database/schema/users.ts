import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  char,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    name: text("name"),
    baseCurrency: char("base_currency", { length: 3 }).notNull().default("UAH"),
    timezone: text("timezone").notNull().default("Europe/Kyiv"),
    aiSuggestions: boolean("ai_suggestions").notNull().default(false),
    // When the user answered the question about AI suggestions; null until they have.
    aiConsentAt: timestamp("ai_consent_at", { withTimezone: true }),
    // When the address in `email` was proved by a link sent to it; null until then.
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    // The address the user wants to change to, until the link sent there is opened.
    pendingEmail: text("pending_email"),
    sessionVersion: integer("session_version").notNull().default(0),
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
