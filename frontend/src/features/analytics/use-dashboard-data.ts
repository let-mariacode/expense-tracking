import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/app/api-context.ts";
import { categoriesQueryOptions } from "@/features/categories/queries.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";

import {
  analyticsSummaryQueryOptions,
  analyticsTrendsQueryOptions,
  topExpensesQueryOptions,
} from "./queries.ts";
import { monthRange, previousMonth } from "./view.ts";

export function useDashboardData(input: {
  keys: string[];
  selected: string;
  today: string;
  walletId: string;
  currency: string | undefined;
  withLargest: boolean;
}) {
  const api = useApi();

  const { keys, selected, today, walletId, currency } = input;

  const previous = previousMonth(selected);
  const selectedRange = monthRange(selected, today);
  const previousRange = monthRange(previous, today);

  const scope = walletId ? { wallet_id: walletId } : {};
  const base = currency ? { display_currency: currency, exclude_transfers: true, ...scope } : null;
  const enabled = base !== null;
  const fallback = { display_currency: "UAH", exclude_transfers: true, ...scope };

  const trends = useQuery({
    ...analyticsTrendsQueryOptions(
      api,
      { from: `${keys[0] ?? selected}-01`, to: today, ...(base ?? fallback) },
      "month",
    ),
    enabled,
    placeholderData: (data) => data,
  });

  const walletTrends = useQuery({
    ...analyticsTrendsQueryOptions(
      api,
      {
        from: `${keys[0] ?? selected}-01`,
        to: today,
        ...(base ?? fallback),
        exclude_transfers: false,
      },
      "month",
    ),
    enabled: enabled && walletId !== "",
  });

  const summary = useQuery({
    ...analyticsSummaryQueryOptions(api, { ...selectedRange, ...(base ?? fallback) }),
    enabled,
    placeholderData: (data) => data,
  });

  const before = useQuery({
    ...analyticsSummaryQueryOptions(api, { ...previousRange, ...(base ?? fallback) }),
    enabled,
    placeholderData: (data) => data,
  });

  const categories = useQuery(categoriesQueryOptions(api));
  const wallets = useQuery({ ...walletsQueryOptions(api, currency), enabled });

  const largest = useQuery({
    ...topExpensesQueryOptions(api, { ...selectedRange, ...(base ?? fallback) }),
    enabled: enabled && input.withLargest,
    placeholderData: (data) => data,
  });

  return {
    previous,
    selectedRange,
    previousRange,
    trends,
    walletTrends,
    summary,
    before,
    categories,
    wallets,
    largest,
  };
}
