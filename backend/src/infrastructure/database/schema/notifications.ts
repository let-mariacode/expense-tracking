import { sql } from "drizzle-orm";
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";

export const NOTIFICATION_KINDS = [
  "import_finished",
  "import_failed",
  "sync_done",
  "sync_failed",
  "rates_updated",
] as const;

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: NOTIFICATION_KINDS }).notNull(),
    // Values for the client to word the message with; no text is stored.
    params: jsonb("params").$type<Record<string, string | number>>().notNull(),
    dedupeKey: text("dedupe_key"),
    createdAt: instant("created_at").notNull().defaultNow(),
    readAt: instant("read_at"),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    uniqueIndex("notifications_user_dedupe_unique").on(t.userId, t.dedupeKey),
    check(
      "notifications_kind_valid",
      sql`${t.kind} IN ('import_finished', 'import_failed', 'sync_done', 'sync_failed', 'rates_updated')`,
    ),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;
