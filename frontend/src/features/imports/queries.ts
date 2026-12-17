import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";
import type { ImportRowStatus } from "../../api/schemas.ts";

export const importsQueryKey = ["imports"] as const;

export const importPolling = { intervalMs: 1500 };

export const importsQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: importsQueryKey, queryFn: () => api.getImports() });

export const importQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: [...importsQueryKey, id],
    queryFn: () => api.getImport(id),
    refetchInterval: (query) => {
      const status = query.state.data?.status;

      return status === "pending" || status === "processing" ? importPolling.intervalMs : false;
    },
  });

export const importRowsQueryOptions = (api: ApiClient, id: string, status: ImportRowStatus) =>
  infiniteQueryOptions({
    queryKey: [...importsQueryKey, id, "rows", status],
    queryFn: ({ pageParam }) => api.getImportRows(id, status, pageParam),
    initialPageParam: null as number | null,
    getNextPageParam: (page) => page.next_after,
  });
