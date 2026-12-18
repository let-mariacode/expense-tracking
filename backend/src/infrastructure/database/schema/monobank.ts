import { sql } from "drizzle-orm";
import {
  char,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users.js";
import { wallets } from "./wallets.js";

export const MONOBANK_INTEGRATION_STATUSES = ["active", "invalid_token"] as const;

export const MONOBANK_WEBHOOK_STATES = ["ok", "repaired", "repair_failed"] as const;

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const monobankIntegrations = pgTable(
  "monobank_integrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenNonce: text("token_nonce").notNull(),
    tokenAuthTag: text("token_auth_tag").notNull(),
    tokenKeyVersion: integer("token_key_version").notNull(),
    status: text("status", { enum: MONOBANK_INTEGRATION_STATUSES }).notNull().default("active"),
    webhookSecretHash: char("webhook_secret_hash", { length: 64 }),
    webhookRegisteredAt: instant("webhook_registered_at"),
    webhookCheckedAt: instant("webhook_checked_at"),
    webhookState: text("webhook_state", { enum: MONOBANK_WEBHOOK_STATES }),
    nextStatementAt: instant("next_statement_at").notNull().defaultNow(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("monobank_integrations_user_unique").on(t.userId),
    uniqueIndex("monobank_integrations_webhook_unique").on(t.webhookSecretHash),
    check("monobank_integrations_status_valid", sql`${t.status} IN ('active', 'invalid_token')`),
    check(
      "monobank_integrations_webhook_state_valid",
      sql`${t.webhookState} IN ('ok', 'repaired', 'repair_failed')`,
    ),
  ],
);

export const monobankAccounts = pgTable(
  "monobank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    walletId: uuid("wallet_id")
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    providerAccountId: text("provider_account_id").notNull(),
    accountType: text("account_type").notNull(),
    maskedPan: text("masked_pan"),
    bankBalance: numeric("bank_balance", { precision: 14, scale: 2 }).notNull(),
    creditLimit: numeric("credit_limit", { precision: 14, scale: 2 }).notNull(),
    bankBalanceAt: instant("bank_balance_at").notNull(),
    connectedAt: instant("connected_at").notNull(),
    historyFrom: instant("history_from").notNull(),
    syncedTo: instant("synced_to").notNull(),
    forwardWindowTo: instant("forward_window_to"),
    forwardPageTo: instant("forward_page_to"),
    backfillTarget: instant("backfill_target"),
    backfillPageTo: instant("backfill_page_to"),
    backfillOrigin: instant("backfill_origin"),
    backfillEmptyWindows: integer("backfill_empty_windows").notNull().default(0),
    syncRequestedAt: instant("sync_requested_at"),
    lastSyncedAt: instant("last_synced_at"),
    lastErrorCode: text("last_error_code"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("monobank_accounts_user_account_unique").on(t.userId, t.providerAccountId),
    uniqueIndex("monobank_accounts_wallet_unique").on(t.walletId),
  ],
);

export const monobankRawItems = pgTable(
  "monobank_raw_items",
  {
    walletId: uuid("wallet_id")
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    providerTransactionId: text("provider_transaction_id").notNull(),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: "monobank_raw_items_pk",
      columns: [t.walletId, t.providerTransactionId],
    }),
    index("monobank_raw_items_retention_idx")
      .on(t.updatedAt)
      .where(sql`${t.raw} IS NOT NULL`),
  ],
);

export type MonobankIntegrationRow = typeof monobankIntegrations.$inferSelect;
export type MonobankAccountRow = typeof monobankAccounts.$inferSelect;
