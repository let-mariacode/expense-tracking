import type { Database } from "../../infrastructure/database/client.js";
import type { WalletRow } from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField, notFound } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { hasValidMinorUnits } from "../../shared/money/money.js";
import { normalizeText } from "../../shared/text/normalize.js";
import { assertBalanceInRange } from "../transactions/limits.js";

import { createWalletsRepository, type WalletWithBalance } from "./wallets.repository.js";

export const walletNotFound = () => notFound("wallet_not_found", "Wallet not found");

async function assertNameFree(tx: Database, userId: string, name: string): Promise<void> {
  const repo = createWalletsRepository(tx);

  await repo.lockNames(userId);

  if ((await repo.takenNames(userId)).has(normalizeText(name))) {
    throw new AppError(409, "wallet_name_taken", "A wallet with this name already exists");
  }
}

function assertFitsCurrency(amount: string, currency: string): void {
  if (!hasValidMinorUnits(new Decimal(amount), currency)) {
    throw invalidField("initial_balance", `Too many decimal places for ${currency}`);
  }
}

export function createWalletsService(deps: { db: Database }) {
  const { db } = deps;

  const repo = createWalletsRepository(db);

  async function getWithBalance(userId: string, id: string): Promise<WalletWithBalance> {
    const [wallet] = await repo.listWithBalance(userId, { id, includeArchived: true });

    if (!wallet) throw walletNotFound();

    return wallet;
  }

  return {
    list(userId: string, includeArchived: boolean): Promise<WalletWithBalance[]> {
      return repo.listWithBalance(userId, { includeArchived });
    },

    async create(
      userId: string,
      input: { name: string; type: WalletRow["type"]; currency: string; initialBalance: string },
    ): Promise<WalletWithBalance> {
      assertFitsCurrency(input.initialBalance, input.currency);

      const wallet = await db.transaction(async (tx) => {
        await assertNameFree(tx, userId, input.name);

        return createWalletsRepository(tx).insert({ ...input, userId });
      });

      return getWithBalance(userId, wallet.id);
    },

    async update(
      userId: string,
      id: string,
      changes: {
        name?: string | undefined;
        type?: WalletRow["type"] | undefined;
        initialBalance?: string | undefined;
        archived?: boolean | undefined;
      },
    ): Promise<WalletWithBalance> {
      const wallet = await repo.findOwned(userId, id);

      if (!wallet) throw walletNotFound();

      const { name, type, initialBalance, archived } = changes;

      if (initialBalance !== undefined) assertFitsCurrency(initialBalance, wallet.currency);

      const values: Parameters<typeof repo.update>[2] = {};

      if (name !== undefined) values.name = name;

      if (type !== undefined) values.type = type;

      if (initialBalance !== undefined) values.initialBalance = initialBalance;

      if (archived !== undefined) {
        values.archivedAt = archived ? (wallet.archivedAt ?? new Date()) : null;
      }

      await db.transaction(async (tx) => {
        // Wallets that shared a name before this check keep it until one is renamed.
        if (name !== undefined && normalizeText(name) !== normalizeText(wallet.name)) {
          await assertNameFree(tx, userId, name);
        }

        await createWalletsRepository(tx).update(userId, id, values);

        if (initialBalance !== undefined) await assertBalanceInRange(tx, id);
      });

      return getWithBalance(userId, id);
    },
  };
}

export type WalletsService = ReturnType<typeof createWalletsService>;
