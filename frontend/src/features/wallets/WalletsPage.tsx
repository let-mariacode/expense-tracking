import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { ConvertedAmount } from "@/features/currencies/ConvertedAmount.tsx";
import { useDisplayCurrency } from "@/features/currencies/display-currency.tsx";
import { walletsQueryKey, walletsQueryOptions } from "./queries.ts";
import { WalletForm } from "./WalletForm.tsx";

export function WalletsPage() {
  const api = useApi();
  const { t } = useTranslation();
  const { currency: displayCurrency } = useDisplayCurrency();
  const wallets = useQuery({
    ...walletsQueryOptions(api, displayCurrency),
    enabled: displayCurrency !== undefined,
  });
  const [showArchived, setShowArchived] = useState(false);

  if (wallets.isPending) {
    return <output className="block text-sm text-muted-foreground">{t("wallets.loading")}</output>;
  }

  if (wallets.isError) {
    return (
      <ErrorNotice
        message="wallets.loadError"
        detail={errorMessageKey(wallets.error)}
        onRetry={() => void wallets.refetch()}
      />
    );
  }

  const visible = wallets.data.filter((wallet) => showArchived || !wallet.archived);

  return (
    <div className="grid gap-6">
      <h1 className="text-xl font-semibold">{t("wallets.title")}</h1>

      {wallets.data.some((wallet) => wallet.archived) ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
          />
          {t("wallets.showArchived")}
        </label>
      ) : null}

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("wallets.empty")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {visible.map((wallet) => (
            <li key={wallet.id}>
              <WalletCard wallet={wallet} />
            </li>
          ))}
        </ul>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("wallets.create")}</h2>
          </CardTitle>
        </CardHeader>

        <CardContent>
          <WalletForm />
        </CardContent>
      </Card>
    </div>
  );
}

function WalletCard({ wallet }: { wallet: Wallet }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);

  const archive = useMutation({
    mutationFn: (archived: boolean) => api.updateWallet(wallet.id, { archived }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: walletsQueryKey }),
  });

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h2>{wallet.name}</h2>
        </CardTitle>

        <p className="text-xs text-muted-foreground">
          {t(`wallets.types.${wallet.type}`)} · {wallet.currency}
          {wallet.archived ? ` · ${t("wallets.archived")}` : null}
        </p>
      </CardHeader>

      <CardContent className="grid gap-3">
        {editing ? (
          <WalletForm wallet={wallet} onDone={() => setEditing(false)} />
        ) : (
          <>
            <p>
              <span className="text-muted-foreground">{t("wallets.balance")}: </span>
              <span className="text-lg font-semibold tabular-nums">
                {formatMoney(wallet.balance, wallet.currency, { locale: i18n.language })}
              </span>

              {wallet.converted_balance ? (
                <ConvertedAmount
                  conversion={wallet.converted_balance}
                  originalCurrency={wallet.currency}
                  live
                />
              ) : null}
            </p>

            {archive.isError ? <ErrorNotice message={errorMessageKey(archive.error)} /> : null}

            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                {t("common.edit")}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                disabled={archive.isPending}
                onClick={() => archive.mutate(!wallet.archived)}
              >
                {wallet.archived ? t("wallets.restore") : t("wallets.archive")}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
