import type { Database } from "../../infrastructure/database/client.js";
import { forEachPaced } from "../../shared/async/pacer.js";
import { unauthorized } from "../../shared/errors/app-error.js";
import { Decimal } from "../../shared/money/decimal.js";
import type { RatesService } from "../currencies/rates.service.js";
import type { UnavailableReason } from "../currencies/rates.types.js";
import { createSplitsRepository } from "../transactions/splits.repository.js";
import { createUsersRepository } from "../users/users.repository.js";

import {
  createSummary,
  createTrend,
  type ConvertedItem,
  type SummaryResult,
  type TrendInterval,
  type TrendPoint,
} from "./analytics.calculations.js";
import { createAnalyticsRepository } from "./analytics.repository.js";

export interface AnalyticsParams {
  from: string;
  to: string;
  excludeTransfers: boolean;
  displayCurrency?: string | undefined;
  walletId?: string | undefined;
}

export interface TopExpensesParams {
  from: string;
  to: string;
  limit: number;
  displayCurrency?: string | undefined;
  walletId?: string | undefined;
}

export interface Unconverted {
  count: number;
  byCurrency: { currency: string; count: number; reason: UnavailableReason }[];
}

interface Report {
  timezone: string;
  displayCurrency: string;
  items: ConvertedItem[];
  unconverted: Unconverted;
}

export function createAnalyticsService(deps: { db: Database; ratesService: RatesService }) {
  const { db, ratesService } = deps;

  const users = createUsersRepository(db);
  const repo = createAnalyticsRepository(db);
  const splits = createSplitsRepository(db);

  async function load(userId: string, params: AnalyticsParams): Promise<Report> {
    const user = await users.findById(userId);

    if (!user) throw unauthorized();

    const displayCurrency = params.displayCurrency ?? user.baseCurrency;

    const rows = await repo.findInRange(userId, {
      from: params.from,
      to: params.to,
      timezone: user.timezone,
      excludeTransfers: params.excludeTransfers,
      walletId: params.walletId,
    });

    const conversions = await ratesService.convertAtTransactionDates(
      rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt,
        amount: row.amount,
        currency: row.currency,
      })),
      displayCurrency,
    );

    const items: ConvertedItem[] = [];

    const missing = new Map<string, { count: number; reason: UnavailableReason }>();

    await forEachPaced(rows, (row) => {
      const converted = conversions.get(row.id);

      if (converted?.status === "ok") {
        items.push({
          localDay: row.localDay,
          categoryId: row.categoryId,
          amount: converted.amount,
          refund: row.refund,
        });

        return;
      }

      const entry = missing.get(row.currency) ?? { count: 0, reason: "not_published" as const };

      missing.set(row.currency, {
        count: entry.count + 1,
        reason:
          entry.reason === "provider_unavailable" || converted?.reason === "provider_unavailable"
            ? "provider_unavailable"
            : "not_published",
      });
    });

    const byCurrency = [...missing.entries()]
      .map(([currency, { count, reason }]) => ({ currency, count, reason }))
      .toSorted((a, b) => a.currency.localeCompare(b.currency));

    return {
      timezone: user.timezone,
      displayCurrency,
      items,
      unconverted: { count: byCurrency.reduce((sum, entry) => sum + entry.count, 0), byCurrency },
    };
  }

  return {
    async topExpenses(userId: string, params: TopExpensesParams) {
      const user = await users.findById(userId);

      if (!user) throw unauthorized();

      const displayCurrency = params.displayCurrency ?? user.baseCurrency;

      const candidates = await repo.findLargestExpenses(
        userId,
        { ...params, timezone: user.timezone },
        params.limit,
      );

      const conversions = await ratesService.convertAtTransactionDates(
        candidates.map((row) => ({
          id: row.id,
          occurredAt: row.occurredAt,
          amount: row.net,
          currency: row.currency,
        })),
        displayCurrency,
      );

      const largest = candidates
        .flatMap((row) => {
          const converted = conversions.get(row.id);

          return converted?.status === "ok" ? [{ ...row, amount: converted.amount }] : [];
        })
        .toSorted(
          (a, b) =>
            new Decimal(b.amount).comparedTo(a.amount) ||
            b.occurredAt.getTime() - a.occurredAt.getTime() ||
            a.id.localeCompare(b.id),
        )
        .slice(0, params.limit);

      const ids = largest.map((row) => row.id);

      const rows = new Map((await repo.findByIds(userId, ids)).map((row) => [row.id, row]));

      const parts = await splits.forTransactions(userId, ids);

      return {
        displayCurrency,
        items: largest.flatMap(({ id, amount }) => {
          const transaction = rows.get(id);

          return transaction ? [{ transaction, splits: parts.get(id) ?? [], amount }] : [];
        }),
      };
    },

    async summary(
      userId: string,
      params: AnalyticsParams,
    ): Promise<
      SummaryResult & { timezone: string; displayCurrency: string; unconverted: Unconverted }
    > {
      const report = await load(userId, params);

      const summary = createSummary(report.displayCurrency);

      await forEachPaced(report.items, summary.add);

      return {
        ...summary.result(),
        timezone: report.timezone,
        displayCurrency: report.displayCurrency,
        unconverted: report.unconverted,
      };
    },

    async trends(
      userId: string,
      params: AnalyticsParams & { interval: TrendInterval },
    ): Promise<{
      series: TrendPoint[];
      timezone: string;
      displayCurrency: string;
      unconverted: Unconverted;
    }> {
      const report = await load(userId, params);

      const series = createTrend(
        { from: params.from, to: params.to, interval: params.interval },
        report.displayCurrency,
      );

      await forEachPaced(report.items, series.add);

      return {
        series: series.result(),
        timezone: report.timezone,
        displayCurrency: report.displayCurrency,
        unconverted: report.unconverted,
      };
    },
  };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
