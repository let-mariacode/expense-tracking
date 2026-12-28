import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/app/api-context.ts";

import { monobankQueryOptions } from "./queries.ts";

export function useMonobankAvailable(): boolean {
  const api = useApi();

  return useQuery(monobankQueryOptions(api)).data?.available === true;
}
