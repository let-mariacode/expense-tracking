import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const notificationsQueryKey = ["notifications"] as const;

const POLL_MS = 30_000;

export const notificationsQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: notificationsQueryKey,
    queryFn: () => api.getNotifications(),
    refetchInterval: POLL_MS,
  });
