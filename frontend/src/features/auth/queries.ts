import { queryOptions } from "@tanstack/react-query";

import type { ApiClient } from "../../api/client.ts";

export const passwordResetQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: ["password-reset"], queryFn: () => api.getPasswordReset() });

export const meQueryKey = ["users", "me"] as const;

export const accountRestoredKey = ["account-restored"] as const;

export const meQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: meQueryKey, queryFn: () => api.getMe() });
