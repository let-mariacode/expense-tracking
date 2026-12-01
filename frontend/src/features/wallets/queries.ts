import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client.ts";

export const walletsQueryKey = ["wallets"] as const;

export const walletsQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: walletsQueryKey, queryFn: () => api.getWallets() });
