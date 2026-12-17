import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const walletsQueryKey = ["wallets"] as const;

export const walletsQueryOptions = (api: ApiClient, displayCurrency?: string) =>
  queryOptions({
    queryKey: displayCurrency ? [...walletsQueryKey, displayCurrency] : walletsQueryKey,
    queryFn: () => api.getWallets(displayCurrency),
  });
