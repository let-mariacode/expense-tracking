import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client.ts";

export const walletsQueryKey = ["wallets"] as const;

/**
 * With a display currency every wallet also carries its balance at current
 * rates, which costs a rate lookup: only the wallets page asks for it.
 */
export const walletsQueryOptions = (api: ApiClient, displayCurrency?: string) =>
  queryOptions({
    queryKey: displayCurrency ? [...walletsQueryKey, displayCurrency] : walletsQueryKey,
    queryFn: () => api.getWallets(displayCurrency),
  });
