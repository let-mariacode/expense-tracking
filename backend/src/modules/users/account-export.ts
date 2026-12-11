import { eq, getTableColumns } from "drizzle-orm";
import type { Database } from "../../infrastructure/database/client.js";
import {
  categories,
  importRows,
  imports,
  merchantCache,
  merchantRules,
  monobankAccounts,
  monobankIntegrations,
  monobankRawItems,
  transactionAuditLog,
  transactionSplits,
  transactions,
  users,
  wallets,
} from "../../infrastructure/database/schema/index.js";

/** Bump when the shape of the export changes in a way readers must notice. */
export const ACCOUNT_EXPORT_VERSION = 1;

/** Top-level keys only: `{ baseCurrency }` becomes `{ base_currency }`. Stored JSON is left as it is. */
function snakeCaseKeys<T extends object>(row: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`),
      value,
    ]),
  );
}

const rows = (list: object[]) => list.map(snakeCaseKeys);

/**
 * Everything the service stores about one user, as plain data. Left out on
 * purpose, because they are secrets or not the user's data: the password
 * hash, refresh tokens, the encrypted Monobank token and its webhook secret
 * hash, and the bytes of an upload that has not been parsed yet. Money stays
 * a decimal string and instants are ISO 8601 (the JSON encoding of Date).
 */
export async function buildAccountExport(db: Database, userId: string, exportedAt: Date) {
  const { passwordHash: _hash, ...userColumns } = getTableColumns(users);
  const { fileContent: _file, ...importColumns } = getTableColumns(imports);

  const [user] = await db.select(userColumns).from(users).where(eq(users.id, userId));

  if (!user) return undefined;

  const [
    walletRows,
    categoryRows,
    transactionRows,
    splitRows,
    auditRows,
    ruleRows,
    cacheRows,
    importList,
    importRowList,
    integrationRows,
    accountRows,
    rawItemRows,
  ] = await Promise.all([
    db.select().from(wallets).where(eq(wallets.userId, userId)),
    db.select().from(categories).where(eq(categories.userId, userId)),
    db.select().from(transactions).where(eq(transactions.userId, userId)),
    db.select().from(transactionSplits).where(eq(transactionSplits.userId, userId)),
    db.select().from(transactionAuditLog).where(eq(transactionAuditLog.userId, userId)),
    db.select().from(merchantRules).where(eq(merchantRules.userId, userId)),
    db.select().from(merchantCache).where(eq(merchantCache.userId, userId)),
    db.select(importColumns).from(imports).where(eq(imports.userId, userId)),
    db
      .select(getTableColumns(importRows))
      .from(importRows)
      .innerJoin(imports, eq(importRows.importId, imports.id))
      .where(eq(imports.userId, userId)),
    db
      .select({
        status: monobankIntegrations.status,
        webhookRegisteredAt: monobankIntegrations.webhookRegisteredAt,
        createdAt: monobankIntegrations.createdAt,
        updatedAt: monobankIntegrations.updatedAt,
      })
      .from(monobankIntegrations)
      .where(eq(monobankIntegrations.userId, userId)),
    db.select().from(monobankAccounts).where(eq(monobankAccounts.userId, userId)),
    db
      .select(getTableColumns(monobankRawItems))
      .from(monobankRawItems)
      .innerJoin(wallets, eq(monobankRawItems.walletId, wallets.id))
      .where(eq(wallets.userId, userId)),
  ]);

  return {
    format_version: ACCOUNT_EXPORT_VERSION,
    exported_at: exportedAt.toISOString(),
    user: snakeCaseKeys(user),
    wallets: rows(walletRows),
    categories: rows(categoryRows),
    transactions: rows(transactionRows),
    transaction_splits: rows(splitRows),
    transaction_audit_log: rows(auditRows),
    merchant_rules: rows(ruleRows),
    merchant_cache: rows(cacheRows),
    imports: rows(importList),
    import_rows: rows(importRowList),
    monobank_integration: rows(integrationRows)[0] ?? null,
    monobank_accounts: rows(accountRows),
    monobank_raw_items: rows(rawItemRows),
  };
}

export type AccountExport = NonNullable<Awaited<ReturnType<typeof buildAccountExport>>>;
