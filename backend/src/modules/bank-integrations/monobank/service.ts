import { and, asc, desc, eq, isNull } from "drizzle-orm";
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
import { AppError, invalidField, notFound } from "../../../shared/errors/app-error.js";
import { Decimal } from "../../../shared/money/decimal.js";
import { serializeMoney } from "../../../shared/money/money.js";
import { normalizeText } from "../../../shared/text/normalize.js";
import {
  createNotificationsRepository,
  notifySafely,
} from "../../notifications/notifications.repository.js";
import { createWalletsRepository } from "../../wallets/wallets.repository.js";

import {
  MonobankError,
  STATEMENT_INTERVAL_MS,
  STATEMENT_WINDOW_MS,
  type MonobankClient,
  type StatementItem,
} from "./client.js";
import { ingestStatementItems } from "./ingest-items.js";
import { currencyOf, fromMinorUnits } from "./mapping.js";
import type { TokenCipher } from "./token-cipher.js";
import { hashSecret, registerWebhook as registerWebhookFor, WEBHOOK_PATH } from "./webhook.js";

export { WEBHOOK_PATH };

export const EARLIEST_HISTORY = new Date("2017-01-01T00:00:00Z");

export const MAX_HISTORY_MONTHS = 120;

export interface MonobankServiceDeps {
  db: Database;
  client: MonobankClient;
  cipher: TokenCipher;
  publicBaseUrl?: string | undefined;
  enqueueSync?: (() => Promise<void>) | undefined;
  logger: Pick<Logger, "info" | "warn">;
  now?: (() => Date) | undefined;
}

const notConnected = () => notFound("monobank_not_connected", "Monobank is not connected");

const queueUnavailable = () =>
  new AppError(503, "queue_unavailable", "Synchronization is not available");

function historyTarget(now: Date, months: number): Date | undefined {
  if (months <= 0) return undefined;

  const target = new Date(now);

  target.setUTCMonth(target.getUTCMonth() - months);

  return target < EARLIEST_HISTORY ? EARLIEST_HISTORY : target;
}

function deepen(account: MonobankAccountRow, target: Date | undefined) {
  if (!target || target >= account.historyFrom) return {};

  if (account.backfillTarget && account.backfillTarget <= target) return {};

  return {
    backfillTarget: target,
    backfillEmptyWindows: 0,
    backfillOrigin: account.backfillTarget
      ? (account.backfillOrigin ?? account.historyFrom)
      : account.historyFrom,
  };
}

const windowsIn = (ms: number) => Math.max(0, Math.ceil(ms / STATEMENT_WINDOW_MS));

/**
 * How far the loading of an account's older history has got, counted in statement
 * requests (one request covers one 31-day window and Monobank allows one per minute).
 * Null when the account is not loading history.
 */
export function historyProgress(account: MonobankAccountRow) {
  const { backfillTarget } = account;

  if (!backfillTarget) return null;

  const origin = account.backfillOrigin ?? account.historyFrom;
  const position = account.backfillPageTo ?? account.historyFrom;

  const total = Math.max(1, windowsIn(origin.getTime() - backfillTarget.getTime()));
  const remaining = Math.min(
    total,
    Math.max(1, windowsIn(position.getTime() - backfillTarget.getTime())),
  );

  return {
    total_requests: total,
    done_requests: total - remaining,
    remaining_requests: remaining,
  };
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

export interface SyncPeriod {
  from: Date;
  to: Date;
}

function assertPeriod({ from, to }: SyncPeriod, now: Date): void {
  const earliest = historyTarget(now, MAX_HISTORY_MONTHS) as Date;

  if (from >= to) throw invalidField("to", "Must be later than from");

  if (from > now) throw invalidField("from", "Must not be in the future");

  if (from < earliest) {
    throw invalidField("from", `Must be within the last ${MAX_HISTORY_MONTHS} months`);
  }
}

/** Moves the forward cursor back over the part of the period that has been read already. */
function reread(account: MonobankAccountRow, period: SyncPeriod | undefined) {
  if (!period || period.to <= account.historyFrom || period.from >= account.syncedTo) return {};

  const syncedTo = period.from > account.historyFrom ? period.from : account.historyFrom;

  return { syncedTo, forwardWindowTo: null, forwardPageTo: null };
}

function freeName(wanted: string, taken: ReadonlySet<string>): string {
  let name = wanted;

  for (let n = 2; taken.has(normalizeText(name)); n += 1) name = `${wanted} (${n})`;

  return name;
}

export function createMonobankService(deps: MonobankServiceDeps) {
  const { db, client, cipher, logger } = deps;
  const clock = deps.now ?? (() => new Date());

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

  const registerWebhook = (userId: string, token: string) =>
    registerWebhookFor(
      { db, client, publicBaseUrl: deps.publicBaseUrl, logger, now: deps.now },
      userId,
      token,
    ).then(() => undefined);

  async function status(userId: string) {
    const integration = await findIntegration(userId);

    const accounts = integration
      ? await db
          .select({ account: monobankAccounts, wallet: wallets })
          .from(monobankAccounts)
          .innerJoin(wallets, eq(wallets.id, monobankAccounts.walletId))
          .where(eq(monobankAccounts.userId, userId))
          .orderBy(desc(wallets.kind), asc(wallets.createdAt), asc(wallets.id))
      : [];

    return {
      available: true,
      connected: integration !== undefined,
      status: integration?.status ?? null,
      webhook_registered: Boolean(integration?.webhookRegisteredAt),
      webhook_state: integration?.webhookState ?? null,
      webhook_checked_at: integration?.webhookCheckedAt?.toISOString() ?? null,
      next_statement_at: integration?.nextStatementAt.toISOString() ?? null,
      statement_interval_seconds: STATEMENT_INTERVAL_MS / 1000,
      accounts: accounts.map(({ account, wallet }) => ({
        wallet_id: wallet.id,
        wallet_name: wallet.name,
        kind: wallet.kind,
        currency: wallet.currency,
        masked_pan: account.maskedPan,
        bank_balance: serializeMoney(new Decimal(account.bankBalance), wallet.currency),
        credit_limit: serializeMoney(new Decimal(account.creditLimit), wallet.currency),
        bank_balance_at: account.bankBalanceAt.toISOString(),
        history_from: account.historyFrom.toISOString(),
        last_synced_at: account.lastSyncedAt?.toISOString() ?? null,
        syncing: account.syncRequestedAt !== null || account.lastSyncedAt === null,
        loading_history: account.backfillTarget !== null,
        history_progress: historyProgress(account),
        archived: wallet.archivedAt !== null,
        error_code: account.lastErrorCode,
      })),
    };
  }

  return {
    status,

    async connect(userId: string, token: string, historyMonths: number) {
      const info = await client.getClientInfo(token).catch((err: unknown) => {
        throw providerError(err);
      });

      const at = now();
      const target = historyTarget(at, historyMonths);
      const encrypted = cipher.encrypt(token, userId);

      const skipped: { currency_code: number; masked_pan: string | null }[] = [];

      await db.transaction(async (tx) => {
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

        const entries = [
          ...info.accounts.map((account) => ({ ...account, jarTitle: undefined })),
          ...info.jars.map((jar) => ({
            id: jar.id,
            type: "jar",
            currencyCode: jar.currencyCode,
            balance: jar.balance,
            creditLimit: 0,
            maskedPan: [] as string[],
            jarTitle: jar.title.trim(),
          })),
        ];

        for (const account of entries) {
          const isJar = account.jarTitle !== undefined;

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

          const bankName = isJar
            ? `Monobank jar${account.jarTitle ? ` ${account.jarTitle.slice(0, 60)}` : ""}`
            : `Monobank ${account.type}${suffix}`;

          // The bank may name two accounts alike, or the user has taken the name by hand.
          const name = freeName(bankName, await createWalletsRepository(tx).takenNames(userId));

          const [wallet] = await tx
            .insert(wallets)
            .values({
              userId,
              name,
              type: isJar ? "ewallet" : "bank_card",
              kind: isJar ? "jar" : "regular",
              currency,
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
            backfillOrigin: target ? at : null,
          });
        }
      });

      await registerWebhook(userId, token);

      await deps.enqueueSync?.().catch(() => undefined);

      return { ...(await status(userId)), skipped_accounts: skipped };
    },

    /**
     * Asks for a synchronization. A period makes the statements from its start be read again, as
     * far back as needed; reading always goes on to the present, so that history has no holes.
     */
    async requestSync(userId: string, historyMonths: number, period?: SyncPeriod) {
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

      if (period) assertPeriod(period, at);

      const months = historyTarget(at, historyMonths);

      const target = period && (!months || period.from < months) ? period.from : months;

      const accounts = await db
        .select()
        .from(monobankAccounts)
        .where(eq(monobankAccounts.userId, userId));

      for (const account of accounts) {
        await db
          .update(monobankAccounts)
          .set({ syncRequestedAt: at, ...deepen(account, target), ...reread(account, period) })
          .where(eq(monobankAccounts.id, account.id));
      }

      await deps.enqueueSync().catch(() => {
        throw queueUnavailable();
      });

      return status(userId);
    },

    async disconnect(userId: string): Promise<void> {
      const integration = await findIntegration(userId);

      if (!integration) throw notConnected();

      if (integration.webhookSecretHash) {
        try {
          await client.setWebhook(decryptToken(integration), "");
        } catch {
          logger.warn({}, "Monobank webhook was not removed at the bank");
        }
      }

      await db.delete(monobankIntegrations).where(eq(monobankIntegrations.id, integration.id));
    },

    async findByWebhookSecret(secret: string): Promise<MonobankIntegrationRow | undefined> {
      const [row] = await db
        .select({ integration: monobankIntegrations })
        .from(monobankIntegrations)
        .innerJoin(users, eq(users.id, monobankIntegrations.userId))
        .where(
          and(
            eq(monobankIntegrations.webhookSecretHash, hashSecret(secret)),
            isNull(users.deletedAt),
          ),
        )
        .limit(1);

      return row?.integration;
    },

    async receive(userId: string, providerAccountId: string, item: StatementItem): Promise<void> {
      const added = await db.transaction(async (tx) => {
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

        if (!found) return 0;

        const { account, currency } = found;

        const count = await ingestStatementItems(tx, account, currency, [item]);

        const movedAt = new Date(item.time * 1000);

        if (item.balance !== undefined && movedAt >= account.bankBalanceAt) {
          await tx
            .update(monobankAccounts)
            .set({ bankBalance: fromMinorUnits(item.balance, currency), bankBalanceAt: movedAt })
            .where(eq(monobankAccounts.id, account.id));
        }

        return count;
      });

      if (added > 0) {
        await notifySafely(logger, () =>
          createNotificationsRepository(db).addOrMerge(userId, "sync_done", (previous) => ({
            imported: Number(previous?.imported ?? 0) + added,
          })),
        );
      }
    },
  };
}

export type MonobankService = ReturnType<typeof createMonobankService>;
