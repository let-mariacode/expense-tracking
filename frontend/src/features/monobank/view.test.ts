import { describe, expect, it } from "vitest";

import type { MonobankStatus } from "@/api/schemas.ts";

import { formatAgo, lastSyncedAt, loadingAccounts, secondsLeft, syncProgress } from "./view.ts";

type Account = MonobankStatus["accounts"][number];

const account = (over: Partial<Account>): Account => ({
  wallet_id: "w",
  wallet_name: "Card",
  currency: "UAH",
  bank_balance: "1.00",
  credit_limit: "0.00",
  history_from: "2026-01-01T00:00:00.000Z",
  last_synced_at: null,
  syncing: false,
  loading_history: false,
  history_progress: null,
  archived: false,
  error_code: null,
  ...over,
});

describe("lastSyncedAt", () => {
  it("is the latest sync of the active accounts", () => {
    expect(
      lastSyncedAt([
        account({ last_synced_at: "2026-12-09T10:00:00.000Z" }),
        account({ last_synced_at: "2026-12-09T11:00:00.000Z" }),
        account({ last_synced_at: "2026-12-10T10:00:00.000Z", archived: true }),
        account({}),
      ]),
    ).toBe("2026-12-09T11:00:00.000Z");
  });

  it("is null when nothing has synchronized", () => {
    expect(lastSyncedAt([account({})])).toBeNull();
    expect(lastSyncedAt([])).toBeNull();
  });
});

describe("formatAgo", () => {
  const now = new Date("2026-12-10T12:00:00Z").getTime();

  it("counts minutes, hours and days back", () => {
    expect(formatAgo("2026-12-10T11:55:00Z", "en", now)).toContain("5");
    expect(formatAgo("2026-12-10T09:00:00Z", "en", now)).toContain("3");
    expect(formatAgo("2026-12-08T12:00:00Z", "en", now)).toContain("2");
  });

  it("is null within the first minute", () => {
    expect(formatAgo("2026-12-10T11:59:30Z", "en", now)).toBeNull();
  });
});

describe("loadingAccounts", () => {
  it("lists active accounts that still load history", () => {
    const rows = loadingAccounts([
      account({ wallet_id: "a", loading_history: true }),
      account({ wallet_id: "b", loading_history: true, archived: true }),
      account({ wallet_id: "c" }),
    ]);

    expect(rows.map((row) => row.wallet_id)).toEqual(["a"]);
  });
});

describe("secondsLeft", () => {
  it("rounds up and never goes below zero", () => {
    expect(secondsLeft(10_500, 0)).toBe(11);
    expect(secondsLeft(1000, 5000)).toBe(0);
  });
});

const history = (total: number, done: number) => ({
  total_requests: total,
  done_requests: done,
  remaining_requests: total - done,
});

describe("syncProgress", () => {
  it("is null when no active account synchronizes", () => {
    expect(syncProgress([account({})])).toBeNull();

    expect(
      syncProgress([account({ syncing: true, history_progress: history(3, 1), archived: true })]),
    ).toBeNull();
  });

  it("sums the history requests of the active accounts", () => {
    expect(
      syncProgress([
        account({ history_progress: history(12, 3) }),
        account({ history_progress: history(4, 1) }),
        account({ syncing: true }),
      ]),
    ).toEqual({
      done: 4,
      total: 16,
      percent: 25,
      minutesLeft: 13,
      accounts: { done: 2, total: 3, pending: 1 },
      failed: false,
    });
  });

  it("has no percentage while only the latest transactions are fetched", () => {
    expect(syncProgress([account({ syncing: true })])).toEqual({
      done: 0,
      total: 0,
      percent: null,
      minutesLeft: 1,
      accounts: { done: 0, total: 1, pending: 1 },
      failed: false,
    });
  });

  it("is failed only when every waiting account failed", () => {
    const broken = account({ syncing: true, error_code: "rate_limited" });

    expect(syncProgress([broken, account({})])?.failed).toBe(true);
    expect(syncProgress([broken, account({ syncing: true })])?.failed).toBe(false);
  });
});
