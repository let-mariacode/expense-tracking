import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../../api/client.ts";

export const categoriesQueryKey = ["categories"] as const;

export const categoriesQueryOptions = (api: ApiClient) =>
  queryOptions({ queryKey: categoriesQueryKey, queryFn: () => api.getCategories() });
