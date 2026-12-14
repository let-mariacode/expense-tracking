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

/**
 * "pending" is a blocked amount (a Monobank hold): it is already in the bank's
 * balance, but the bank may still change its amount or replace it with another
 * item. "posted" is final. Rows from every other source are posted.
 */
export const TRANSACTION_STATUSES = ["pending", "posted"] as const;

export const CATEGORY_SOURCES = ["manual", "mcc", "merchant_rule", "llm"] as const;

/**
 * Why a row deserves a second look (Q23). "none" means checked and fine; a
 * null column means nobody has checked the row yet.
 */
export const MERCHANT_FLAGS = ["online_store", "unclear", "none"] as const;

export const AUDIT_ACTIONS = ["create", "update", "delete"] as const;

const money = (name: string) => numeric(name, { precision: 14, scale: 2 });

// Millisecond precision, the same as a JavaScript Date, so a pagination cursor
// built from a row compares equal to that row.
const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

/**
 * Money movements from every source. Amounts are signed: negative is money
 * leaving the wallet.
 *
 * - amount / currency: what the purchase was made in.
 * - settlement_amount / settlement_currency: what the wallet was charged or
 *   credited. The settlement currency is always the wallet currency, so a
 *   balance is a plain sum.
 *
 * Source values of imported and bank-synced rows are never overwritten.
 */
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
    /** Import or sync batch that created the row (Phases 4 and 5). */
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
    /** What the bank first coded the purchase as, when it differs from `mcc`. */
    originalMcc: char("original_mcc", { length: 4 }),
    /** Who got the money, as the bank names them (companies, sole traders and IBAN payments). */
    counterpartyName: text("counterparty_name"),
    /** Tax number (EDRPOU or RNOKPP) of the counterparty. */
    counterpartyTaxId: text("counterparty_tax_id"),
    /** The note the client wrote in the bank's app; the user's own note is separate. */
    bankComment: text("bank_comment"),
    /** In the settlement currency; null when there was none. */
    cashbackAmount: money("cashback_amount"),
    commissionAmount: money("commission_amount"),
    /**
     * The description cleaned of card numbers, ids and cities, used to
     * recognise a merchant. Null until categorization has looked at the row,
     * empty when the description names no merchant.
     */
    merchantKey: text("merchant_key"),
    /** Online store or unclear merchant (Q23); null until the row has been checked. */
    merchantFlag: text("merchant_flag", { enum: MERCHANT_FLAGS }),
    providerTransactionId: text("provider_transaction_id"),
    /** Set by the ingest pipeline (Phase 4); manual rows have none. */
    dedupFingerprint: char("dedup_fingerprint", { length: 64 }),
    categoryId: uuid("category_id").references(() => categories.id),
    categorySource: text("category_source", { enum: CATEGORY_SOURCES }),
    /** The user chose the category (or chose none); automation must not change it. */
    categoryOverridden: boolean("category_overridden").notNull().default(false),
    /** The other side of an internal transfer between the user's wallets (Phase 3). */
    transferTransactionId: uuid("transfer_transaction_id"),
    /**
     * The NBU rate of the settlement currency for the transaction's day (Q9).
     * Null for UAH, and until the rates job has stored that day's rates.
     * Cleared when an edit changes the day or the currency.
     */
    rateId: uuid("rate_id").references(() => exchangeRates.id),
    /**
     * For a refund: the purchase it gives money back for (Q22, optional). Only a
     * link; the amounts of both rows stay as they are, and a refund still counts
     * as income.
     */
    refundOfTransactionId: uuid("refund_of_transaction_id"),
    /** Soft delete: hidden, but still blocks the same row from being imported again. */
    deletedAt: instant("deleted_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // The wallet belongs to the same user and is in the settlement currency.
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
      // Read backwards for the newest-first list.
      .on(t.userId, t.occurredAt, t.id)
      .where(sql`${t.deletedAt} IS NULL`),
    index("transactions_wallet_occurred_idx").on(t.walletId, t.occurredAt),
    index("transactions_category_id_idx").on(t.categoryId),
    // Rows the rates job still has to link to a stored rate.
    index("transactions_rate_unresolved_idx")
      .on(t.occurredAt)
      .where(sql`${t.rateId} IS NULL`),
    index("transactions_user_merchant_idx").on(t.userId, t.merchantKey),
    // Flagged rows of a user, for the "needs a look" filter.
    index("transactions_user_flagged_idx")
      .on(t.userId, t.occurredAt)
      .where(sql`${t.merchantFlag} IN ('online_store', 'unclear')`),
    // Rows categorization has not looked at yet.
    index("transactions_uncategorized_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.merchantKey} IS NULL`),
    // A transaction is the other side of at most one transfer.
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
    // Pending rows of a wallet, for reconciling holds after a sync.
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

/**
 * History of user changes. No foreign key to transactions, so the history of
 * a hard-deleted manual transaction survives.
 */
export const transactionAuditLog = pgTable(
  "transaction_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    transactionId: uuid("transaction_id").notNull(),
    action: text("action", { enum: AUDIT_ACTIONS }).notNull(),
    /** { field: { from, to } }. Money stays a decimal string. */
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
