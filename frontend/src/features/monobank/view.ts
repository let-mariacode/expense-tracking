import type { MonobankStatus } from "@/api/schemas.ts";

type Account = MonobankStatus["accounts"][number];

export const SYNC_COOLDOWN_SECONDS = 60;

export function lastSyncedAt(accounts: readonly Account[]): string | null {
  const times = accounts
    .filter((account) => !account.archived && account.last_synced_at !== null)
    .map((account) => account.last_synced_at as string);

  return times.length === 0 ? null : (times.toSorted().at(-1) ?? null);
}

export function formatAgo(iso: string, locale: string, now: number): string | null {
  const minutes = Math.floor((now - new Date(iso).getTime()) / 60_000);

  if (minutes < 1) return null;

  const format = new Intl.RelativeTimeFormat(locale, { numeric: "always", style: "narrow" });

  if (minutes < 60) return format.format(-minutes, "minute");

  if (minutes < 60 * 24) return format.format(-Math.floor(minutes / 60), "hour");

  return format.format(-Math.floor(minutes / (60 * 24)), "day");
}

export function loadingAccounts(accounts: readonly Account[]): Account[] {
  return accounts.filter((account) => !account.archived && account.loading_history);
}

export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

export interface SyncProgress {
  done: number;
  total: number;
  percent: number | null;
  minutesLeft: number;
  /** Accounts whose latest transactions are already fetched, out of all active ones. */
  accounts: { done: number; total: number; pending: number };
  /** Every account still waiting failed on its last attempt. */
  failed: boolean;
}

export function syncProgress(accounts: readonly Account[]): SyncProgress | null {
  const live = accounts.filter((account) => !account.archived);

  const history = live.flatMap((account) =>
    account.history_progress ? [account.history_progress] : [],
  );

  const syncing = live.filter((account) => account.syncing).length;

  if (history.length === 0 && syncing === 0) return null;

  const total = history.reduce((sum, item) => sum + item.total_requests, 0);
  const done = history.reduce((sum, item) => sum + item.done_requests, 0);
  const left = history.reduce((sum, item) => sum + item.remaining_requests, 0);

  return {
    done,
    total,
    percent: total > 0 ? Math.min(99, Math.floor((done / total) * 100)) : null,
    minutesLeft: Math.max(1, left + syncing),
    accounts: { done: live.length - syncing, total: live.length, pending: syncing },
    failed: live
      .filter((account) => account.syncing || account.history_progress)
      .every((account) => account.error_code !== null),
  };
}
