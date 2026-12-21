import { useEffect, useState } from "react";

import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";

import { monobankQueryOptions } from "./queries.ts";
import { formatAgo } from "./view.ts";

/** How long ago each Monobank wallet was synchronized, as the text shown next to it. */
export function useSyncLabel(wallets: readonly Wallet[]) {
  const api = useApi();
  const { t, i18n } = useTranslation();
  const [now, setNow] = useState(() => Date.now());

  const status = useQuery({
    ...monobankQueryOptions(api),
    enabled: wallets.some((wallet) => wallet.source === "monobank"),
  });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);

    return () => clearInterval(timer);
  }, []);

  return (wallet: Wallet, short: boolean): string => {
    const last = status.data?.accounts.find(
      (account) => account.wallet_id === wallet.id,
    )?.last_synced_at;

    if (!last) return t("wallets.sync.monobankUnknown");

    const ago = formatAgo(last, i18n.language, now) ?? t("monobank.justNow");

    return t(short ? "wallets.sync.monobankShort" : "wallets.sync.monobank", { ago });
  };
}
