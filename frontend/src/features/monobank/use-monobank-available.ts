import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/app/api-context.ts";

import { monobankQueryOptions } from "./queries.ts";

/** Whether the server is set up for Monobank. False until it has said so. */
export function useMonobankAvailable(): boolean {
  const api = useApi();

  return useQuery(monobankQueryOptions(api)).data?.available === true;
}
