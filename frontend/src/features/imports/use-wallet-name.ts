import { useQuery } from "@tanstack/react-query";

import { useApi } from "@/app/api-context.ts";
import { walletsQueryOptions } from "@/features/wallets/queries.ts";

export function useWalletName(walletId: string | undefined): string | undefined {
  const api = useApi();
  const wallets = useQuery(walletsQueryOptions(api));

  return walletId ? wallets.data?.find((wallet) => wallet.id === walletId)?.name : undefined;
}
