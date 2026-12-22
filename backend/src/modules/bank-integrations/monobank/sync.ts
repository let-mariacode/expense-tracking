import { and, asc, eq, isNull, lte, sql } from "drizzle-orm";
import type { Logger } from "pino";

import type { Database } from "../../../infrastructure/database/client.js";
import {
  monobankAccounts,
  monobankIntegrations,
  wallets,
  type MonobankAccountRow,
} from "../../../infrastructure/database/schema/index.js";
import {
  createNotificationsRepository,
  notifySafely,
} from "../../notifications/notifications.repository.js";

import {
  MonobankError,
  STATEMENT_INTERVAL_MS,
  STATEMENT_PAGE_SIZE,
  STATEMENT_WINDOW_MS,
  type MonobankClient,
  type StatementItem,
} from "./client.js";
import { dropReplacedHolds } from "./holds.js";
import { ingestStatementItems } from "./ingest-items.js";
import type { TokenCipher } from "./token-cipher.js";

export const SCHEDULED_SYNC_MS = 60 * 60 * 1000;

export const SYNC_OVERLAP_MS = 3 * 24 * 60 * 60 * 1000;

export interface SyncDeps {
  db: Database;
  client: MonobankClient;
  cipher: TokenCipher;
  logger: Pick<Logger, "info" | "warn">;
  now?: (() => Date) | undefined;
}

export type SyncStepResult =
  | { outcome: "idle" }
  | { outcome: "synced"; imported: number }
  | { outcome: "failed" };

interface Work {
  account: MonobankAccountRow;
  currency: string;
  kind: "forward" | "backfill";
}

export function needsCatchUp(account: MonobankAccountRow, now: Date): boolean {
  return (
    account.syncRequestedAt !== null ||
    account.forwardWindowTo !== null ||
    account.lastSyncedAt === null ||
    now.getTime() - account.lastSyncedAt.getTime() >= SCHEDULED_SYNC_MS
  );
}

async function nextWork(db: Database, userId: string, now: Date): Promise<Work | undefined> {
  const rows = await db
    .select({ account: monobankAccounts, currency: wallets.currency })
    .from(monobankAccounts)
    .innerJoin(wallets, eq(wallets.id, monobankAccounts.walletId))
    .where(and(eq(monobankAccounts.userId, userId), isNull(wallets.archivedAt)))
    .orderBy(
      sql`${monobankAccounts.lastErrorCode} IS NOT NULL`,
      sql`${monobankAccounts.lastSyncedAt} ASC NULLS FIRST`,
      asc(monobankAccounts.id),
    );

  const forward = rows.find((row) => needsCatchUp(row.account, now));

  if (forward) return { ...forward, kind: "forward" };

  const backfill = rows.find((row) => row.account.backfillTarget !== null);

  return backfill ? { ...backfill, kind: "backfill" } : undefined;
}

function windowOf({ account, kind }: Work, now: Date) {
  if (kind === "backfill") {
    const windowTo = account.historyFrom;

    const from = new Date(
      Math.max(
        (account.backfillTarget as Date).getTime(),
        windowTo.getTime() - STATEMENT_WINDOW_MS,
      ),
    );

    return { from, windowTo, to: account.backfillPageTo ?? windowTo };
  }

  const from = new Date(
    Math.max(account.historyFrom.getTime(), account.syncedTo.getTime() - SYNC_OVERLAP_MS),
  );

  const windowTo =
    account.forwardWindowTo ??
    new Date(Math.min(now.getTime(), from.getTime() + STATEMENT_WINDOW_MS));

  return { from, windowTo, to: account.forwardPageTo ?? windowTo };
}

function nextPageTo(items: StatementItem[], from: Date, to: Date): Date | undefined {
  if (items.length < STATEMENT_PAGE_SIZE) return undefined;

  let oldest = Math.min(...items.map((item) => item.time)) * 1000;

  if (oldest >= to.getTime()) oldest = to.getTime() - 1000;

  return oldest >= from.getTime() ? new Date(oldest) : undefined;
}

function cursorUpdate(
  work: Work,
  items: StatementItem[],
  range: ReturnType<typeof windowOf>,
  now: Date,
): Partial<MonobankAccountRow> {
  const { account, kind } = work;

  const pageTo = nextPageTo(items, range.from, range.to);

  if (kind === "forward") {
    if (pageTo) return { forwardWindowTo: range.windowTo, forwardPageTo: pageTo };

    const caughtUp = range.windowTo.getTime() >= now.getTime();

    return {
      syncedTo: range.windowTo,
      forwardWindowTo: null,
      forwardPageTo: null,
      ...(caughtUp ? { lastSyncedAt: now, syncRequestedAt: null } : { lastSyncedAt: null }),
    };
  }

  if (pageTo) return { backfillPageTo: pageTo };

  const done = range.from.getTime() <= (account.backfillTarget as Date).getTime();

  return {
    historyFrom: range.from,
    backfillPageTo: null,
    backfillEmptyWindows: 0,
    ...(done ? { backfillTarget: null, backfillOrigin: null } : {}),
  };
}

export async function runSyncStep(
  deps: SyncDeps,
  integration: { id: string; userId: string },
): Promise<SyncStepResult> {
  const { db, client, cipher, logger } = deps;

  const now = new Date(Math.floor((deps.now?.() ?? new Date()).getTime() / 1000) * 1000);

  const work = await nextWork(db, integration.userId, now);

  if (!work) return { outcome: "idle" };

  const [claimed] = await db
    .update(monobankIntegrations)
    .set({ nextStatementAt: new Date(now.getTime() + STATEMENT_INTERVAL_MS) })
    .where(
      and(
        eq(monobankIntegrations.id, integration.id),
        eq(monobankIntegrations.status, "active"),
        lte(monobankIntegrations.nextStatementAt, now),
      ),
    )
    .returning();

  if (!claimed) return { outcome: "idle" };

  const range = windowOf(work, now);

  const notifications = createNotificationsRepository(db);

  const accountId = work.account.id;

  try {
    const token = cipher.decrypt(
      {
        ciphertext: claimed.tokenCiphertext,
        nonce: claimed.tokenNonce,
        authTag: claimed.tokenAuthTag,
        keyVersion: claimed.tokenKeyVersion,
      },
      claimed.userId,
    );

    const items = await client.getStatement(token, {
      accountId: work.account.providerAccountId,
      from: range.from,
      to: range.to,
    });

    const imported = await db.transaction(async (tx) => {
      const count = await ingestStatementItems(tx, work.account, work.currency, items);

      await dropReplacedHolds(tx, work.account, { from: range.from, to: range.to }, items);

      await tx
        .update(monobankAccounts)
        .set({ ...cursorUpdate(work, items, range, now), lastErrorCode: null })
        .where(eq(monobankAccounts.id, accountId));

      return count;
    });

    logger.info({ accountId, kind: work.kind, imported }, "Monobank statement synced");

    if (imported > 0) {
      await notifySafely(logger, () =>
        notifications.addOrMerge(integration.userId, "sync_done", (previous) => ({
          imported: Number(previous?.imported ?? 0) + imported,
        })),
      );
    }

    return { outcome: "synced", imported };
  } catch (err) {
    const code = err instanceof MonobankError ? err.kind : "sync_failed";

    if (code === "invalid_token") {
      await db
        .update(monobankIntegrations)
        .set({ status: "invalid_token" })
        .where(eq(monobankIntegrations.id, integration.id));
    }

    await db
      .update(monobankAccounts)
      .set({ lastErrorCode: code })
      .where(eq(monobankAccounts.id, accountId));

    logger.warn({ accountId, code }, "Monobank sync failed");

    // Reported when an account starts failing, not on every retry after that.
    if (code === "invalid_token" || work.account.lastErrorCode === null) {
      await notifySafely(logger, () =>
        notifications.addOrMerge(integration.userId, "sync_failed", () => ({ reason: code })),
      );
    }

    return { outcome: "failed" };
  }
}
