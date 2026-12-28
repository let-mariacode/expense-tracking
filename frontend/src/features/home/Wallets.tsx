import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { type ShellLayout } from "@/app/layouts/use-layout.ts";
import { ConvertedAmount } from "@/features/currencies/ConvertedAmount.tsx";
import { useSyncLabel } from "@/features/monobank/use-sync-label.ts";
import { currencySymbol, walletColor } from "@/features/wallets/view.ts";
import { formatMoney } from "@/lib/money.ts";
import { FOCUS, LINK } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

const WALLET_LIMIT = 4;

export const TYPE_FILTERS = ["", "expense", "income"] as const;

function WalletTile(props: { wallet: Wallet; compact: boolean; syncLabel: string }) {
  const { wallet, compact } = props;

  const { t, i18n } = useTranslation();

  return (
    <Link
      to="/wallets"
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-20 border border-border bg-card hover:border-border-hover",
        compact ? "w-39 flex-none p-4" : "p-4.5",
        FOCUS,
      )}
    >
      <span className={cn("flex gap-2.5", compact ? "flex-col" : "items-center")}>
        <span
          aria-hidden
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-13 text-14 font-extrabold",
            walletColor(wallet.id),
          )}
        >
          {currencySymbol(wallet.currency)}
        </span>

        <span className="truncate text-13 font-bold text-chip-foreground">{wallet.name}</span>
      </span>

      <span className={cn("font-extrabold tabular-nums", compact ? "text-18" : "text-22")}>
        {formatMoney(wallet.balance, wallet.currency, { locale: i18n.language })}
      </span>

      {compact ? null : wallet.converted_balance &&
        wallet.converted_balance.currency !== wallet.currency ? (
        <ConvertedAmount
          conversion={wallet.converted_balance}
          originalCurrency={wallet.currency}
          live
          plain
          className="text-12 text-muted-soft"
        />
      ) : (
        <span className="text-12 text-muted-foreground">
          {wallet.source === "monobank" ? props.syncLabel : t("wallets.sync.manualShort")}
        </span>
      )}
    </Link>
  );
}

export function Wallets({ wallets, layout }: { wallets: readonly Wallet[]; layout: ShellLayout }) {
  const { t } = useTranslation();

  const mobile = layout === "mobile";

  const syncLabel = useSyncLabel(wallets);

  return (
    <section aria-label={t("home.wallets")} className="grid min-w-0 gap-3.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-18 font-extrabold">{t("home.wallets")}</h2>

        <Link to="/wallets" className={LINK}>
          {t("home.allWallets")}
        </Link>
      </div>

      <div
        className={cn(
          mobile
            ? "-mx-5 flex gap-3 overflow-x-auto px-5 [scrollbar-width:none]"
            : "grid grid-cols-2 gap-4",
          layout === "desktop" && "grid-cols-4",
        )}
      >
        {(mobile ? wallets : wallets.slice(0, WALLET_LIMIT)).map((wallet) => (
          <WalletTile
            key={wallet.id}
            wallet={wallet}
            compact={mobile}
            syncLabel={syncLabel(wallet, true)}
          />
        ))}
      </div>
    </section>
  );
}
