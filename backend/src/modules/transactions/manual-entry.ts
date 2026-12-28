import type { Database } from "../../infrastructure/database/client.js";
import type {
  CategoryRow,
  TransactionRow,
  WalletRow,
} from "../../infrastructure/database/schema/index.js";
import { AppError } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { createCategoriesRepository } from "../categories/categories.repository.js";
import { categoryNotFound } from "../categories/categories.service.js";
import { createWalletsRepository } from "../wallets/wallets.repository.js";
import { walletNotFound } from "../wallets/wallets.service.js";

import { resolveAmounts } from "./amounts.js";
import { diff } from "./audit-diff.js";
import { type NewTransactionInput } from "./inputs.js";
import { assertBalanceInRange } from "./limits.js";
import { createTransactionsRepository } from "./transactions.repository.js";

export const reversed = (amount: string) => new Decimal(amount).negated().toFixed();

export async function insertManual(
  tx: Database,
  userId: string,
  wallet: WalletRow,
  input: Omit<NewTransactionInput, "walletId">,
): Promise<TransactionRow> {
  const currency = input.currency ?? wallet.currency;

  const amounts = resolveAmounts({
    amount: input.amount,
    currency,
    walletCurrency: wallet.currency,
    settlementAmount: input.settlementAmount,
  });

  const repo = createTransactionsRepository(tx);

  const row = await repo.insert({
    userId,
    walletId: wallet.id,
    source: "manual",
    occurredAt: input.occurredAt ?? new Date(),
    ...amounts,
    currency,
    settlementCurrency: wallet.currency,
    description: input.description,
    normalizedDescription: normalizeText(input.description),
    categoryId: input.categoryId ?? null,
    categorySource: input.categoryId ? "manual" : null,
    categoryOverridden: Boolean(input.categoryId),
  });

  await repo.addAuditEntry({
    userId,
    transactionId: row.id,
    action: "create",
    changes: diff(null, row),
  });

  await assertBalanceInRange(tx, wallet.id);

  return row;
}

export async function lockWallet(
  tx: Database,
  userId: string,
  walletId: string,
  options: { mustBeActive: boolean },
): Promise<WalletRow> {
  const wallet = await createWalletsRepository(tx).findOwned(userId, walletId, "no key update");

  if (!wallet) throw walletNotFound();

  if (options.mustBeActive && wallet.archivedAt) {
    throw new AppError(409, "wallet_archived", "The wallet is archived");
  }

  return wallet;
}

export async function lockCategory(
  tx: Database,
  userId: string,
  categoryId: string,
): Promise<CategoryRow> {
  const category = await createCategoriesRepository(tx).findVisible(userId, categoryId, "share");

  if (!category) throw categoryNotFound();

  return category;
}
