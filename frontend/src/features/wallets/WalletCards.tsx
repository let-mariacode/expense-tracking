import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Wallet } from "@/api/schemas.ts";
import { ConvertedAmount } from "@/features/currencies/ConvertedAmount.tsx";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { currencySymbol, walletColor, walletKind } from "./view.ts";

const FOCUS =
  "outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

/** "Monobank" chip, or "Manual" for everything else. */
function SourceChip({ wallet }: { wallet: Wallet }) {
  const { t } = useTranslation();

  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-1.25 text-12 font-bold",
        wallet.source === "monobank"
          ? "bg-accent-from/14 text-accent-text"
          : "bg-sidebar-border text-muted-foreground",
      )}
    >
      {wallet.kind === "jar"
        ? t("wallets.sources.monobankJar")
        : t(`wallets.sources.${wallet.source}`)}
    </span>
  );
}

/** The balance converted to the display currency, nothing when it is already in it. */
function Converted({ wallet, className }: { wallet: Wallet; className: string }) {
  return wallet.converted_balance ? (
    <ConvertedAmount
      conversion={wallet.converted_balance}
      originalCurrency={wallet.currency}
      live
      plain
      className={className}
    />
  ) : null;
}

/** A wallet of the desktop and tablet grid: a button that selects the wallet. */
export function WalletCard(props: { wallet: Wallet; selected: boolean; onSelect(): void }) {
  const { t, i18n } = useTranslation();
  const { wallet } = props;

  return (
    <button
      type="button"
      aria-pressed={props.selected}
      onClick={props.onSelect}
      className={cn(
        "flex min-h-50 w-full flex-col items-start justify-between gap-3.5 rounded-22 border-thick p-5 text-left text-foreground",
        FOCUS,
        props.selected
          ? "border-primary bg-gradient-wallet"
          : "border-border bg-card hover:border-border-hover",
        wallet.archived && "opacity-60",
      )}
    >
      <span className="flex w-full items-center justify-between">
        <span
          aria-hidden
          className={cn(
            "flex size-11 items-center justify-center rounded-13 text-15 font-extrabold",
            walletColor(wallet.id),
          )}
        >
          {currencySymbol(wallet.currency)}
        </span>

        <SourceChip wallet={wallet} />
      </span>

      <span className="grid gap-1">
        <span className="text-13 font-semibold text-muted-foreground">
          {walletKind(wallet, t)}
          {wallet.archived ? ` · ${t("wallets.archived")}` : null}
        </span>

        <span className="text-16 font-extrabold">{wallet.name}</span>
      </span>

      <span className="grid gap-1">
        <span className="text-26 font-extrabold tracking-brand tabular-nums">
          {formatMoney(wallet.balance, wallet.currency, { locale: i18n.language })}
        </span>

        <Converted wallet={wallet} className="text-12 text-muted-soft" />
      </span>
    </button>
  );
}

/** The dashed "Add wallet" tile, in the grid and (shorter) at the end of the mobile list. */
export function AddWalletTile(props: { onClick(): void; compact?: boolean }) {
  const { t } = useTranslation();

  return (
    <button
      type="button"
      onClick={props.onClick}
      className={cn(
        "flex w-full items-center justify-center border-thick border-dashed border-border-hover text-14 font-bold text-muted-foreground hover:text-foreground",
        FOCUS,
        props.compact ? "min-h-16 rounded-20" : "min-h-50 flex-col gap-2.5 rounded-22",
      )}
    >
      {props.compact ? null : <Plus aria-hidden className="size-6" />}

      {props.compact ? `+ ${t("wallets.addWallet")}` : t("wallets.addWallet")}
    </button>
  );
}

/** A wallet of the mobile list: a row card; tapping it opens the edit sheet. */
export function WalletRow(props: { wallet: Wallet; onOpen(): void }) {
  const { t, i18n } = useTranslation();
  const { wallet } = props;

  return (
    <button
      type="button"
      onClick={props.onOpen}
      className={cn(
        "flex w-full items-center gap-3.5 rounded-20 border border-border bg-card p-4 text-left text-foreground",
        FOCUS,
        wallet.archived && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-14 text-16 font-extrabold",
          walletColor(wallet.id),
        )}
      >
        {currencySymbol(wallet.currency)}
      </span>

      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-15 font-extrabold">{wallet.name}</span>

        <span className="text-12 text-muted-foreground">
          {wallet.archived
            ? t("wallets.archived")
            : wallet.source === "monobank"
              ? t("wallets.sync.monobankShort")
              : t("wallets.sync.manualShort")}
        </span>
      </span>

      <span className="grid justify-items-end gap-0.5 tabular-nums">
        <span className="text-16 font-extrabold">
          {formatMoney(wallet.balance, wallet.currency, { locale: i18n.language })}
        </span>

        <Converted wallet={wallet} className="text-11 text-muted-soft" />
      </span>
    </button>
  );
}
