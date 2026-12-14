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

/** What the last check of the webhook found: ours (ok), gone and registered again, or gone for good. */
export const MONOBANK_WEBHOOK_STATES = ["ok", "repaired", "repair_failed"] as const;

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/**
 * A user's connection to Monobank: the encrypted personal token and the
 * request pacing. Disconnecting deletes the row; the linked accounts stay.
 */
export const monobankIntegrations = pgTable(
  "monobank_integrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** AES-256-GCM, base64. See docs/phase-5-monobank.md. */
    tokenCiphertext: text("token_ciphertext").notNull(),
    tokenNonce: text("token_nonce").notNull(),
    tokenAuthTag: text("token_auth_tag").notNull(),
    tokenKeyVersion: integer("token_key_version").notNull(),
    status: text("status", { enum: MONOBANK_INTEGRATION_STATUSES }).notNull().default("active"),
    /** SHA-256 of the secret in the webhook URL; the secret itself is not stored. */
    webhookSecretHash: char("webhook_secret_hash", { length: 64 }),
    webhookRegisteredAt: instant("webhook_registered_at"),
    /** When the bank was last asked which webhook it holds. */
    webhookCheckedAt: instant("webhook_checked_at"),
    webhookState: text("webhook_state", { enum: MONOBANK_WEBHOOK_STATES }),
    /** No statement request before this instant (one per 60 seconds per token). */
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

/**
 * A Monobank account linked to a wallet, with its synchronization cursors.
 *
 * - Statements from `historyFrom` to `syncedTo` have been read.
 * - `backfillTarget` is set while older history is still being walked back.
 * - `*WindowTo` / `*PageTo` hold a window that needs more than one request.
 */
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
    /** As the bank reports it (it includes the credit limit); never used as the ledger. */
    bankBalance: numeric("bank_balance", { precision: 14, scale: 2 }).notNull(),
    creditLimit: numeric("credit_limit", { precision: 14, scale: 2 }).notNull(),
    bankBalanceAt: instant("bank_balance_at").notNull(),
    /** Movements up to this instant are already inside the balance read at connect. */
    connectedAt: instant("connected_at").notNull(),
    historyFrom: instant("history_from").notNull(),
    syncedTo: instant("synced_to").notNull(),
    forwardWindowTo: instant("forward_window_to"),
    forwardPageTo: instant("forward_page_to"),
    backfillTarget: instant("backfill_target"),
    backfillPageTo: instant("backfill_page_to"),
    backfillEmptyWindows: integer("backfill_empty_windows").notNull().default(0),
    /** Set by a manual sync; cleared once the account has caught up. */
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

/** Raw bank data of each synced movement, cleared after 90 days like imports (Q16). */
export const monobankRawItems = pgTable(
  "monobank_raw_items",
  {
    walletId: uuid("wallet_id")
      .notNull()
      .references(() => wallets.id, { onDelete: "cascade" }),
    providerTransactionId: text("provider_transaction_id").notNull(),
    /** The latest version the bank sent. The stored transaction keeps the first one. */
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
