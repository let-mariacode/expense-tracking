import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const currenciesQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: ["currencies"],
    queryFn: () => api.getCurrencies(),
    staleTime: 60 * 60 * 1000,
  });
