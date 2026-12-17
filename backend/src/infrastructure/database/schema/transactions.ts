import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  numeric,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { categories } from "./categories.js";
import { exchangeRates } from "./exchange-rates.js";
import { users } from "./users.js";
import { wallets } from "./wallets.js";

export const TRANSACTION_SOURCES = ["manual", "import", "monobank"] as const;

export const TRANSACTION_STATUSES = ["pending", "posted"] as const;

export const CATEGORY_SOURCES = ["manual", "mcc", "merchant_rule", "llm"] as const;

export const MERCHANT_FLAGS = ["online_store", "unclear", "none"] as const;

export const AUDIT_ACTIONS = ["create", "update", "delete"] as const;

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    walletId: uuid("wallet_id").notNull(),
    occurredAt: instant("occurred_at").notNull(),
    source: text("source", { enum: TRANSACTION_SOURCES }).notNull(),
    batchId: uuid("batch_id"),
    status: text("status", { enum: TRANSACTION_STATUSES }).notNull().default("posted"),
    amount: money("amount").notNull(),
    currency: char("currency", { length: 3 }).notNull(),
    settlementAmount: money("settlement_amount").notNull(),
    settlementCurrency: char("settlement_currency", { length: 3 }).notNull(),
    description: text("description").notNull().default(""),
    normalizedDescription: text("normalized_description").notNull().default(""),
    merchantName: text("merchant_name"),
    mcc: char("mcc", { length: 4 }),
    originalMcc: char("original_mcc", { length: 4 }),
    counterpartyName: text("counterparty_name"),
    counterpartyTaxId: text("counterparty_tax_id"),
    bankComment: text("bank_comment"),
    cashbackAmount: money("cashback_amount"),
    commissionAmount: money("commission_amount"),
    merchantKey: text("merchant_key"),
    merchantFlag: text("merchant_flag", { enum: MERCHANT_FLAGS }),
    providerTransactionId: text("provider_transaction_id"),
    dedupFingerprint: char("dedup_fingerprint", { length: 64 }),
    categoryId: uuid("category_id").references(() => categories.id),
    categorySource: text("category_source", { enum: CATEGORY_SOURCES }),
    categoryOverridden: boolean("category_overridden").notNull().default(false),
    transferTransactionId: uuid("transfer_transaction_id"),
    rateId: uuid("rate_id").references(() => exchangeRates.id),
    refundOfTransactionId: uuid("refund_of_transaction_id"),
    deletedAt: instant("deleted_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "transactions_wallet_owner_currency_fk",
      columns: [t.walletId, t.userId, t.settlementCurrency],
      foreignColumns: [wallets.id, wallets.userId, wallets.currency],
    }),
    foreignKey({
      name: "transactions_transfer_fk",
      columns: [t.transferTransactionId],
      foreignColumns: [t.id],
    }).onDelete("set null"),
    foreignKey({
      name: "transactions_refund_of_fk",
      columns: [t.refundOfTransactionId],
      foreignColumns: [t.id],
    }).onDelete("set null"),
    index("transactions_refund_of_idx")
      .on(t.refundOfTransactionId)
      .where(sql`${t.refundOfTransactionId} IS NOT NULL`),
    check(
      "transactions_refund_not_self",
      sql`${t.refundOfTransactionId} IS NULL OR ${t.refundOfTransactionId} <> ${t.id}`,
    ),
    index("transactions_user_occurred_idx")
      .on(t.userId, t.occurredAt, t.id)
      .where(sql`${t.deletedAt} IS NULL`),
    index("transactions_wallet_occurred_idx").on(t.walletId, t.occurredAt),
    index("transactions_category_id_idx").on(t.categoryId),
    index("transactions_rate_unresolved_idx")
      .on(t.occurredAt)
      .where(sql`${t.rateId} IS NULL`),
    index("transactions_user_merchant_idx").on(t.userId, t.merchantKey),
    index("transactions_user_flagged_idx")
      .on(t.userId, t.occurredAt)
      .where(sql`${t.merchantFlag} IN ('online_store', 'unclear')`),
    index("transactions_uncategorized_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.merchantKey} IS NULL`),
    uniqueIndex("transactions_transfer_unique")
      .on(t.transferTransactionId)
      .where(sql`${t.transferTransactionId} IS NOT NULL`),
    uniqueIndex("transactions_wallet_provider_id_unique")
      .on(t.walletId, t.providerTransactionId)
      .where(sql`${t.providerTransactionId} IS NOT NULL`),
    uniqueIndex("transactions_wallet_fingerprint_unique")
      .on(t.walletId, t.dedupFingerprint)
      .where(sql`${t.dedupFingerprint} IS NOT NULL`),
    check(
      "transactions_transfer_not_self",
      sql`${t.transferTransactionId} IS NULL OR ${t.transferTransactionId} <> ${t.id}`,
    ),
    check("transactions_status_valid", sql`${t.status} IN ('pending', 'posted')`),
    index("transactions_wallet_pending_idx")
      .on(t.walletId, t.occurredAt)
      .where(sql`${t.status} = 'pending' AND ${t.deletedAt} IS NULL`),
    check("transactions_source_valid", sql`${t.source} IN ('manual', 'import', 'monobank')`),
    check(
      "transactions_category_source_valid",
      sql`${t.categorySource} IN ('manual', 'mcc', 'merchant_rule', 'llm')`,
    ),
    check(
      "transactions_merchant_flag_valid",
      sql`${t.merchantFlag} IN ('online_store', 'unclear', 'none')`,
    ),
    check("transactions_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
    check("transactions_amount_signs_match", sql`sign(${t.amount}) = sign(${t.settlementAmount})`),
    check(
      "transactions_same_currency_same_amount",
      sql`${t.currency} <> ${t.settlementCurrency} OR ${t.amount} = ${t.settlementAmount}`,
    ),
  ],
);

export const transactionAuditLog = pgTable(
  "transaction_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id").notNull(),
    action: text("action", { enum: AUDIT_ACTIONS }).notNull(),
    changes: jsonb("changes").$type<AuditChanges>().notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("transaction_audit_log_transaction_idx").on(t.transactionId),
    index("transaction_audit_log_user_idx").on(t.userId),
    check("transaction_audit_log_action_valid", sql`${t.action} IN ('create', 'update', 'delete')`),
  ],
);

export type AuditChanges = Record<string, { from: string | null; to: string | null }>;

export type TransactionRow = typeof transactions.$inferSelect;
export type NewTransactionRow = typeof transactions.$inferInsert;
