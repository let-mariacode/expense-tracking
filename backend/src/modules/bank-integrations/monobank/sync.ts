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
  MonobankError,
  STATEMENT_INTERVAL_MS,
  STATEMENT_PAGE_SIZE,
  STATEMENT_WINDOW_MS,
  type MonobankClient,
  type StatementItem,
} from "./client.js";
import { dropReplacedHolds, ingestStatementItems } from "./ingest-items.js";
import type { TokenCipher } from "./token-cipher.js";

/** How often an account is caught up without being asked. Webhooks can be missed. */
export const SCHEDULED_SYNC_MS = 60 * 60 * 1000;

/** Re-read on every catch-up: a movement can appear a while after its own time. */
export const SYNC_OVERLAP_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Walking back stops after this many empty windows in a row. The API has no
 * account opening date, and one quiet month must not end the history.
 */
export const EMPTY_WINDOWS_TO_STOP = 3;

export interface SyncDeps {
  db: Database;
  client: MonobankClient;
  cipher: TokenCipher;
  logger: Pick<Logger, "info" | "warn">;
  now?: (() => Date) | undefined;
}

export type SyncStepResult =
  /** Nothing to do, or the 60-second interval has not passed. */
  { outcome: "idle" } | { outcome: "synced"; imported: number } | { outcome: "failed" };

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

/** Recent movements before old history; accounts that just failed go last. */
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

/** The time range of the next request of a piece of work. */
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

/**
 * A full page means older movements of the window were cut off: the next
 * request ends at the oldest one received. Undefined when the window is done.
 */
function nextPageTo(items: StatementItem[], from: Date, to: Date): Date | undefined {
  if (items.length < STATEMENT_PAGE_SIZE) return undefined;

  let oldest = Math.min(...items.map((item) => item.time)) * 1000;

  // A whole page within one second would otherwise be requested forever.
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

  const empty = items.length === 0 && account.backfillPageTo === null;
  const emptyWindows = empty ? account.backfillEmptyWindows + 1 : 0;
  const done =
    emptyWindows >= EMPTY_WINDOWS_TO_STOP ||
    range.from.getTime() <= (account.backfillTarget as Date).getTime();

  return {
    historyFrom: range.from,
    backfillPageTo: null,
    backfillEmptyWindows: done ? 0 : emptyWindows,
    ...(done ? { backfillTarget: null } : {}),
  };
}

/**
 * Makes at most one statement request for a connection and stores the result.
 * All progress is in the database, so it resumes after a restart. The request
 * slot is claimed with one UPDATE, so two processes never both use it.
 */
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

    return { outcome: "failed" };
  }
}
