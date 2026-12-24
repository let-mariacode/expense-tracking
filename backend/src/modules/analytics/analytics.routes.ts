import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";

import { errorResponseSchema } from "../../shared/errors/error-response.js";
import { toTransactionResponse } from "../transactions/transactions.schemas.js";

import {
  summaryQuerySchema,
  summaryResponseSchema,
  topExpensesQuerySchema,
  topExpensesResponseSchema,
  toUnconvertedResponse,
  trendsQuerySchema,
  trendsResponseSchema,
} from "./analytics.schemas.js";
import type { AnalyticsService } from "./analytics.service.js";

export const analyticsRoutes: FastifyPluginAsyncZod<{
  analyticsService: AnalyticsService;
}> = async (app, { analyticsService }) => {
  app.addHook("onRequest", app.authenticate);

  const common = { tags: ["analytics"], security: [{ bearerAuth: [] }] };

  const errors = { 400: errorResponseSchema, 401: errorResponseSchema };

  app.get(
    "/analytics/summary",
    {
      schema: {
        ...common,
        summary: "Totals and category breakdown for a date range",
        description:
          "Every transaction is converted to the display currency at the NBU rate of its own day " +
          "before anything is added up. Days are in the user's time zone. Expenses are transactions " +
          "with a negative amount and are reported as positive numbers. A refund linked to its " +
          "purchase is not income: it is taken off the expenses of the purchase's category, in the " +
          "period the refund arrived, so that period may be negative. An unlinked positive amount " +
          "is income. Transactions with no rate for their day are listed in `unconverted` and left " +
          "out of the totals.",
        querystring: summaryQuerySchema,
        response: { 200: summaryResponseSchema, ...errors },
      },
    },
    async (request) => {
      const query = request.query;

      const result = await analyticsService.summary(request.userId, {
        from: query.date_from,
        to: query.date_to,
        excludeTransfers: query.exclude_transfers,
        displayCurrency: query.display_currency,
        walletId: query.wallet_id,
      });

      const categories = (list: typeof result.expenseCategories) =>
        list.map((entry) => ({
          category_id: entry.categoryId,
          total: entry.total,
          percentage: entry.percentage,
          count: entry.count,
        }));

      return {
        from: query.date_from,
        to: query.date_to,
        timezone: result.timezone,
        display_currency: result.displayCurrency,
        exclude_transfers: query.exclude_transfers,
        unconverted: toUnconvertedResponse(result.unconverted),
        total_expenses: result.totalExpenses,
        total_income: result.totalIncome,
        net: result.net,
        expense_count: result.expenseCount,
        income_count: result.incomeCount,
        expense_categories: categories(result.expenseCategories),
        income_categories: categories(result.incomeCategories),
      };
    },
  );

  app.get(
    "/analytics/top-expenses",
    {
      schema: {
        ...common,
        summary: "The largest purchases of a date range",
        description:
          "Looks at the whole range, not at a page of it. Transfers between the user's wallets " +
          "are left out, as are fully refunded purchases and those with no rate for their day.",
        querystring: topExpensesQuerySchema,
        response: { 200: topExpensesResponseSchema, ...errors },
      },
    },
    async (request) => {
      const query = request.query;

      const result = await analyticsService.topExpenses(request.userId, {
        from: query.date_from,
        to: query.date_to,
        limit: query.limit,
        displayCurrency: query.display_currency,
        walletId: query.wallet_id,
      });

      return {
        display_currency: result.displayCurrency,
        expenses: result.items.map(({ transaction, splits, amount }) => ({
          transaction: toTransactionResponse(transaction, splits),
          amount,
        })),
      };
    },
  );

  app.get(
    "/analytics/trends",
    {
      schema: {
        ...common,
        summary: "Expenses and income per day or month",
        description:
          "Same conversion and day rules as the summary. Periods without transactions are " +
          "included with zero amounts. Months are calendar months in the user's time zone; the " +
          "first and last may be partial when the range does not start or end on a month edge. " +
          "Daily series are limited to 366 days.",
        querystring: trendsQuerySchema,
        response: { 200: trendsResponseSchema, ...errors },
      },
    },
    async (request) => {
      const query = request.query;

      const result = await analyticsService.trends(request.userId, {
        from: query.date_from,
        to: query.date_to,
        interval: query.interval,
        excludeTransfers: query.exclude_transfers,
        displayCurrency: query.display_currency,
        walletId: query.wallet_id,
      });

      return {
        from: query.date_from,
        to: query.date_to,
        interval: query.interval,
        timezone: result.timezone,
        display_currency: result.displayCurrency,
        exclude_transfers: query.exclude_transfers,
        unconverted: toUnconvertedResponse(result.unconverted),
        series: result.series,
      };
    },
  );
};
