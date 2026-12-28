import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Download, Plus, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { useMonobankAvailable } from "@/features/monobank/use-monobank-available.ts";
import { useTransactionDialog } from "@/features/transactions/TransactionDialog.tsx";
import { FOCUS } from "@/lib/styles.ts";
import { cn } from "@/lib/utils.ts";

import { SyncAction } from "./BalanceCard.tsx";

export function QuickTiles() {
  const { t } = useTranslation();
  const dialog = useTransactionDialog();

  const tile = cn(
    "flex min-h-19 flex-col items-center justify-center gap-2 rounded-18 border border-border bg-card text-12 font-bold",
    FOCUS,
  );

  const icon = "size-5.5 text-accent-icon";

  const monobankAvailable = useMonobankAvailable();

  return (
    <div className={cn("grid gap-2.5", monobankAvailable ? "grid-cols-4" : "grid-cols-3")}>
      <button type="button" className={tile} onClick={dialog.openAdd}>
        <Plus aria-hidden className={icon} />
        {t("home.add")}
      </button>

      <button type="button" className={tile} onClick={() => dialog.openAs("transfer")}>
        <ArrowLeftRight aria-hidden className={icon} />
        {t("home.transfer")}
      </button>

      <Link to="/imports" className={tile}>
        <Download aria-hidden className={icon} />
        {t("home.importShort")}
      </Link>

      <SyncAction className="col-span-4">
        {(sync) =>
          sync ? (
            <button
              type="button"
              className={cn(tile, "disabled:text-muted-soft")}
              disabled={sync.disabled}
              onClick={sync.run}
            >
              <RefreshCw aria-hidden className={icon} />
              {sync.short ?? t("home.syncShort")}
            </button>
          ) : (
            <Link to="/monobank" className={tile}>
              <RefreshCw aria-hidden className={icon} />
              {t("home.syncShort")}
            </Link>
          )
        }
      </SyncAction>
    </div>
  );
}
