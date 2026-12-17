import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const meQueryKey = ["users", "me"] as const;

export const meQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: meQueryKey, queryFn: () => api.getMe() });
