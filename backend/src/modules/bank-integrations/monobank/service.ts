import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Logger } from "pino";
import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankAccounts,
  monobankIntegrations,
  users,
  wallets,
  type MonobankAccountRow,
  type MonobankIntegrationRow,
} from "../../../infrastructure/database/schema/index.js";
import { AppError, notFound } from "../../../shared/errors/app-error.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { serializeMoney } from "../../../shared/money/money.js";
import { MonobankError, type MonobankClient, type StatementItem } from "./client.js";
import { ingestStatementItems } from "./ingest-items.js";
import { currencyOf, fromMinorUnits } from "./mapping.js";
import type { TokenCipher } from "./token-cipher.js";

/** Monobank opened in 2017: nothing older is ever asked for. */
export const EARLIEST_HISTORY = new Date("2017-01-01T00:00:00Z");

export const MAX_HISTORY_MONTHS = 120;

export const WEBHOOK_PATH = "/api/v1/webhooks/monobank";

export interface MonobankServiceDeps {
  db: Database;
  client: MonobankClient;
  cipher: TokenCipher;
  /** Where Monobank can reach this API. Without it no webhook is registered. */
  publicBaseUrl?: string | undefined;
  /** Asks the worker to sync now. Without it (no Redis) manual sync is refused. */
  enqueueSync?: (() => Promise<void>) | undefined;
  logger: Pick<Logger, "info" | "warn">;
  now?: (() => Date) | undefined;
}

const notConnected = () => notFound("monobank_not_connected", "Monobank is not connected");

const queueUnavailable = () =>
  new AppError(503, "queue_unavailable", "Synchronization is not available");

const hashSecret = (secret: string) => createHash("sha256").update(secret).digest("hex");

/** `months` before `now`, or undefined when no older history is asked for. */
function historyTarget(now: Date, months: number): Date | undefined {
  if (months <= 0) return undefined;

  const target = new Date(now);

  target.setUTCMonth(target.getUTCMonth() - months);

  return target < EARLIEST_HISTORY ? EARLIEST_HISTORY : target;
}

/** The cursor change that makes the account walk back to `target`, if it has not already. */
function deepen(account: MonobankAccountRow, target: Date | undefined) {
  if (!target || target >= account.historyFrom) return {};
  if (account.backfillTarget && account.backfillTarget <= target) return {};

  return { backfillTarget: target, backfillEmptyWindows: 0 };
}

function providerError(err: unknown): unknown {
  if (!(err instanceof MonobankError)) return err;

  if (err.kind === "invalid_token") {
    return new AppError(400, "invalid_monobank_token", "Monobank did not accept the token");
  }

  if (err.kind === "rate_limited") {
    return new AppError(429, "monobank_rate_limited", "Wait a minute and try again");
  }

  return new AppError(502, "monobank_unavailable", "Monobank is not available, try again later");
}

export function createMonobankService(deps: MonobankServiceDeps) {
  const { db, client, cipher, logger } = deps;
  const clock = deps.now ?? (() => new Date());

  /** The current time in whole seconds, the precision of statement times. */
  const now = () => new Date(Math.floor(clock().getTime() / 1000) * 1000);

  async function findIntegration(userId: string): Promise<MonobankIntegrationRow | undefined> {
    const [row] = await db
      .select()
      .from(monobankIntegrations)
      .where(eq(monobankIntegrations.userId, userId))
      .limit(1);

    return row;
  }

  const decryptToken = (row: MonobankIntegrationRow) =>
    cipher.decrypt(
      {
        ciphertext: row.tokenCiphertext,
        nonce: row.tokenNonce,
        authTag: row.tokenAuthTag,
        keyVersion: row.tokenKeyVersion,
      },
      row.userId,
    );

  /**
   * The hash is stored before the bank is told the URL, because the bank checks
   * the URL with a GET during that call. A failure is not fatal: scheduled sync
   * still works.
   */
  async function registerWebhook(userId: string, token: string): Promise<void> {
    if (!deps.publicBaseUrl) return;

    const secret = randomBytes(32).toString("base64url");
    const mine = eq(monobankIntegrations.userId, userId);

    await db
      .update(monobankIntegrations)
      .set({ webhookSecretHash: hashSecret(secret), webhookRegisteredAt: null })
      .where(mine);

    try {
      await client.setWebhook(token, `${deps.publicBaseUrl}${WEBHOOK_PATH}/${secret}`);

      await db.update(monobankIntegrations).set({ webhookRegisteredAt: now() }).where(mine);
    } catch (err) {
      logger.warn(
        { code: err instanceof MonobankError ? err.kind : "failed" },
        "Monobank webhook was not registered",
      );

      await db.update(monobankIntegrations).set({ webhookSecretHash: null }).where(mine);
    }
  }

  async function status(userId: string) {
    const integration = await findIntegration(userId);

    const accounts = integration
      ? await db
          .select({ account: monobankAccounts, wallet: wallets })
          .from(monobankAccounts)
          .innerJoin(wallets, eq(wallets.id, monobankAccounts.walletId))
          .where(eq(monobankAccounts.userId, userId))
          .orderBy(asc(wallets.createdAt), asc(wallets.id))
      : [];

    return {
      available: true,
      connected: integration !== undefined,
      status: integration?.status ?? null,
      webhook_registered: Boolean(integration?.webhookRegisteredAt),
      accounts: accounts.map(({ account, wallet }) => ({
        wallet_id: wallet.id,
        wallet_name: wallet.name,
        currency: wallet.currency,
        masked_pan: account.maskedPan,
        bank_balance: serializeMoney(new Decimal(account.bankBalance), wallet.currency),
        credit_limit: serializeMoney(new Decimal(account.creditLimit), wallet.currency),
        bank_balance_at: account.bankBalanceAt.toISOString(),
        history_from: account.historyFrom.toISOString(),
        last_synced_at: account.lastSyncedAt?.toISOString() ?? null,
        syncing: account.syncRequestedAt !== null || account.lastSyncedAt === null,
        loading_history: account.backfillTarget !== null,
        archived: wallet.archivedAt !== null,
        error_code: account.lastErrorCode,
      })),
    };
  }

  return {
    status,

    /**
     * Checks the token with client-info and only then stores it, encrypted.
     * Each account becomes a wallet, or is matched to the one it already has.
     */
    async connect(userId: string, token: string, historyMonths: number) {
      const info = await client.getClientInfo(token).catch((err: unknown) => {
        throw providerError(err);
      });

      const at = now();
      const target = historyTarget(at, historyMonths);
      const encrypted = cipher.encrypt(token, userId);
      const skipped: { currency_code: number; masked_pan: string | null }[] = [];

      await db.transaction(async (tx) => {
        // One connection change per user at a time.
        await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");

        const credentials = {
          tokenCiphertext: encrypted.ciphertext,
          tokenNonce: encrypted.nonce,
          tokenAuthTag: encrypted.authTag,
          tokenKeyVersion: encrypted.keyVersion,
          status: "active" as const,
          updatedAt: at,
        };

        await tx
          .insert(monobankIntegrations)
          .values({ userId, ...credentials, nextStatementAt: at })
          .onConflictDoUpdate({ target: monobankIntegrations.userId, set: credentials });

        for (const account of info.accounts) {
          const currency = currencyOf(account.currencyCode);
          const maskedPan = account.maskedPan[0] ?? null;

          if (!currency) {
            skipped.push({ currency_code: account.currencyCode, masked_pan: maskedPan });
            continue;
          }

          const balance = {
            bankBalance: fromMinorUnits(account.balance, currency),
            creditLimit: fromMinorUnits(account.creditLimit, currency),
            bankBalanceAt: at,
          };

          const [existing] = await tx
            .select()
            .from(monobankAccounts)
            .where(
              and(
                eq(monobankAccounts.userId, userId),
                eq(monobankAccounts.providerAccountId, account.id),
              ),
            );

          if (existing) {
            await tx
              .update(monobankAccounts)
              .set({ ...balance, ...deepen(existing, target), syncRequestedAt: at })
              .where(eq(monobankAccounts.id, existing.id));
            continue;
          }

          const suffix = maskedPan ? ` *${maskedPan.slice(-4)}` : "";

          const [wallet] = await tx
            .insert(wallets)
            .values({
              userId,
              name: `Monobank ${account.type}${suffix}`,
              type: "bank_card",
              currency,
              // Own money: the bank's balance includes the credit limit.
              initialBalance: new Decimal(balance.bankBalance).sub(balance.creditLimit).toFixed(),
              source: "monobank",
            })
            .returning();

          if (!wallet) throw new Error("Insert returned no row");

          await tx.insert(monobankAccounts).values({
            userId,
            walletId: wallet.id,
            providerAccountId: account.id,
            accountType: account.type,
            maskedPan,
            ...balance,
            connectedAt: at,
            historyFrom: at,
            syncedTo: at,
            backfillTarget: target ?? null,
          });
        }
      });

      await registerWebhook(userId, token);

      await deps.enqueueSync?.().catch(() => undefined);

      return { ...(await status(userId)), skipped_accounts: skipped };
    },

    /** Marks every account for a catch-up (and optionally older history) and wakes the worker. */
    async requestSync(userId: string, historyMonths: number) {
      const integration = await findIntegration(userId);

      if (!integration) throw notConnected();

      if (integration.status === "invalid_token") {
        throw new AppError(
          409,
          "monobank_token_invalid",
          "Connect Monobank again with a new token",
        );
      }

      if (!deps.enqueueSync) throw queueUnavailable();

      const at = now();
      const target = historyTarget(at, historyMonths);

      const accounts = await db
        .select()
        .from(monobankAccounts)
        .where(eq(monobankAccounts.userId, userId));

      for (const account of accounts) {
        await db
          .update(monobankAccounts)
          .set({ syncRequestedAt: at, ...deepen(account, target) })
          .where(eq(monobankAccounts.id, account.id));
      }

      await deps.enqueueSync().catch(() => {
        throw queueUnavailable();
      });

      return status(userId);
    },

    /** Deletes the token and the webhook. Wallets and transactions stay. */
    async disconnect(userId: string): Promise<void> {
      const integration = await findIntegration(userId);

      if (!integration) throw notConnected();

      if (integration.webhookSecretHash) {
        try {
          await client.setWebhook(decryptToken(integration), "");
        } catch {
          // The URL stops working anyway once the row is gone.
          logger.warn({}, "Monobank webhook was not removed at the bank");
        }
      }

      await db.delete(monobankIntegrations).where(eq(monobankIntegrations.id, integration.id));
    },

    async findByWebhookSecret(secret: string): Promise<MonobankIntegrationRow | undefined> {
      const [row] = await db
        .select()
        .from(monobankIntegrations)
        .where(eq(monobankIntegrations.webhookSecretHash, hashSecret(secret)))
        .limit(1);

      return row;
    },

    /**
     * One movement pushed by the bank. Safe to receive again. An account that is
     * unknown or archived is ignored: refusing it would make the bank turn the
     * webhook off.
     */
    async receive(userId: string, providerAccountId: string, item: StatementItem): Promise<void> {
      await db.transaction(async (tx) => {
        const [found] = await tx
          .select({ account: monobankAccounts, currency: wallets.currency })
          .from(monobankAccounts)
          .innerJoin(wallets, eq(wallets.id, monobankAccounts.walletId))
          .where(
            and(
              eq(monobankAccounts.userId, userId),
              eq(monobankAccounts.providerAccountId, providerAccountId),
              isNull(wallets.archivedAt),
            ),
          );

        if (!found) return;

        const { account, currency } = found;

        await ingestStatementItems(tx, account, currency, [item]);

        const movedAt = new Date(item.time * 1000);

        if (item.balance !== undefined && movedAt >= account.bankBalanceAt) {
          await tx
            .update(monobankAccounts)
            .set({ bankBalance: fromMinorUnits(item.balance, currency), bankBalanceAt: movedAt })
            .where(eq(monobankAccounts.id, account.id));
        }
      });
    },
  };
}

export type MonobankService = ReturnType<typeof createMonobankService>;
