import type { Database } from "../../infrastructure/database/client.js";
import { forEachPaced } from "../../shared/async/pacer.js";
import { unauthorized } from "../../shared/errors/app-error.js";
import type { RatesService } from "../currencies/rates.service.js";
import type { UnavailableReason } from "../currencies/rates.types.js";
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
  /** Defaults to the user's base currency. */
  displayCurrency?: string | undefined;
}

/** Transactions that could not be converted: they are left out of every total. */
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

  /**
   * Reads the user's transactions of the range and converts every one at the
   * NBU rate of its own day (Q11) before anything is added up. A transaction
   * with no rate for its day is counted in `unconverted` and left out: no other
   * day's rate is substituted. Days are the user's own time zone (Q13).
   */
  async function load(userId: string, params: AnalyticsParams): Promise<Report> {
    const user = await users.findById(userId);

    if (!user) throw unauthorized();

    const displayCurrency = params.displayCurrency ?? user.baseCurrency;

    const rows = await repo.findInRange(userId, {
      from: params.from,
      to: params.to,
      timezone: user.timezone,
      excludeTransfers: params.excludeTransfers,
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

    // A long range is many thousands of rows: other requests get a turn in between.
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
