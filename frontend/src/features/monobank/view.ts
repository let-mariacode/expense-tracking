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
