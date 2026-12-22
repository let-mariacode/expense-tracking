import { createHash } from "node:crypto";

import { and, eq, isNull, lt, sql } from "drizzle-orm";

import type { Database } from "../../infrastructure/database/client.js";
import {
  idempotencyKeys,
  transactions,
  users,
  wallets,
} from "../../infrastructure/database/schema/index.js";
import { AppError, invalidField } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import { MAX_MONEY_ABS } from "../../shared/money/money.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Refuses a change that leaves a wallet with a balance outside what DECIMAL(14,2) holds. */
export async function assertBalanceInRange(tx: Database, walletId: string): Promise<void> {
  const [row] = await tx
    .select({
      balance: sql<string>`(${wallets.initialBalance} + coalesce(sum(${transactions.settlementAmount}), 0))::text`,
    })
    .from(wallets)
    .leftJoin(
      transactions,
      and(eq(transactions.walletId, wallets.id), isNull(transactions.deletedAt)),
    )
    .where(eq(wallets.id, walletId))
    .groupBy(wallets.id);

  if (row && new Decimal(row.balance).abs().gt(MAX_MONEY_ABS)) {
    throw new AppError(
      400,
      "balance_out_of_range",
      "The wallet balance would be larger than the largest amount that can be stored",
    );
  }
}

/** A hand-entered date may be at most tomorrow, by the user's own calendar. */
export async function assertNotTooFarAhead(
  tx: Database,
  userId: string,
  occurredAt: Date,
): Promise<void> {
  const [user] = await tx
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId));

  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: user?.timezone ?? "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  if (day.format(occurredAt) > day.format(new Date(Date.now() + DAY_MS))) {
    throw invalidField("occurred_at", "The date cannot be later than tomorrow");
  }
}

/**
 * Claims an idempotency key inside the creating transaction. Returns the row the key already
 * created, or nothing when the caller is the first and has to create it. A request running at the
 * same time with the same key waits here until the first one commits.
 */
export async function claimKey(
  tx: Database,
  userId: string,
  key: string,
  request: unknown,
): Promise<string | undefined> {
  const requestHash = createHash("sha256").update(JSON.stringify(request)).digest("hex");
  const owned = and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key));

  await tx
    .delete(idempotencyKeys)
    .where(
      and(
        eq(idempotencyKeys.userId, userId),
        lt(idempotencyKeys.createdAt, new Date(Date.now() - DAY_MS)),
      ),
    );

  const claimed = await tx
    .insert(idempotencyKeys)
    .values({ userId, key, requestHash })
    .onConflictDoNothing()
    .returning({ key: idempotencyKeys.key });

  if (claimed.length > 0) return undefined;

  const [known] = await tx.select().from(idempotencyKeys).where(owned);

  if (known?.requestHash !== requestHash || !known.transactionId) {
    throw new AppError(
      409,
      "idempotency_key_reused",
      "This Idempotency-Key was already used for a different request",
    );
  }

  return known.transactionId;
}

export async function completeKey(
  tx: Database,
  userId: string,
  key: string,
  transactionId: string,
): Promise<void> {
  await tx
    .update(idempotencyKeys)
    .set({ transactionId })
    .where(and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)));
}
