import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";
import type { AnalyticsParams, TrendInterval } from "../../api/schemas.ts";

export const analyticsQueryKey = ["analytics"] as const;

export const analyticsSummaryQueryOptions = (api: ApiClient, params: AnalyticsParams) =>
  queryOptions({
    queryKey: [...analyticsQueryKey, "summary", params],
    queryFn: () => api.getAnalyticsSummary(params),
  });

export const topExpensesQueryOptions = (api: ApiClient, params: AnalyticsParams) =>
  queryOptions({
    queryKey: [...analyticsQueryKey, "top-expenses", params],
    queryFn: () => api.getTopExpenses(params),
  });

export const analyticsTrendsQueryOptions = (
  api: ApiClient,
  params: AnalyticsParams,
  interval: TrendInterval,
) =>
  queryOptions({
    queryKey: [...analyticsQueryKey, "trends", interval, params],
    queryFn: () => api.getAnalyticsTrends(params, interval),
  });
