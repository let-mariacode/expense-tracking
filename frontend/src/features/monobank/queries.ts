import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const monobankQueryKey = ["monobank"] as const;

export const monobankPolling = { intervalMs: 5000 };

export const monobankQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: monobankQueryKey,
    queryFn: () => api.getMonobank(),
    refetchInterval: (query) => {
      const data = query.state.data;

      const busy =
        data?.status === "active" &&
        data.accounts.some(
          (account) => !account.archived && (account.syncing || account.loading_history),
        );

      return busy ? monobankPolling.intervalMs : false;
    },
  });
