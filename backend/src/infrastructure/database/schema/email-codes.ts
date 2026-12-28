import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

export const emailCodes = pgTable(
  "email_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purpose: text("purpose", { enum: ["register", "reset", "verify"] }).notNull(),
    subject: text("subject").notNull(),
    email: text("email").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("email_codes_purpose_subject_unique").on(t.purpose, t.subject),
    index("email_codes_user_id_idx").on(t.userId),
    check("email_codes_purpose", sql`${t.purpose} IN ('register', 'reset', 'verify')`),
    check("email_codes_attempts_not_negative", sql`${t.attempts} >= 0`),
  ],
);

export type EmailCodeRow = typeof emailCodes.$inferSelect;
