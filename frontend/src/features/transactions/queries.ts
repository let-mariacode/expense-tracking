import { infiniteQueryOptions, type QueryClient } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";
import type { TransactionFilters } from "../../api/schemas.ts";
import { analyticsQueryKey } from "../analytics/queries.ts";
import { notificationsQueryKey } from "../notifications/queries.ts";
import { walletsQueryKey } from "../wallets/queries.ts";

export const transactionsQueryKey = ["transactions"] as const;

export const transactionsQueryOptions = (api: ApiClient, filters: TransactionFilters) =>
  infiniteQueryOptions({
    queryKey: [...transactionsQueryKey, filters],
    queryFn: ({ pageParam }) => api.getTransactions(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
  });

export const invalidateMoney = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: transactionsQueryKey }),
    queryClient.invalidateQueries({ queryKey: walletsQueryKey }),
    queryClient.invalidateQueries({ queryKey: analyticsQueryKey }),
    queryClient.invalidateQueries({ queryKey: notificationsQueryKey }),
  ]);
