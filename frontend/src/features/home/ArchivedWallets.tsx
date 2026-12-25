import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Wallet as WalletIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { EmptyState } from "@/components/ui/empty-state.tsx";
import { walletsQueryKey } from "@/features/wallets/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";

/** Every wallet is archived: said so, with a way back, rather than looking like a new account. */
export function ArchivedWallets({ wallets }: { wallets: readonly Wallet[] }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  const restore = useMutation({
    mutationFn: (id: string) => api.updateWallet(id, { archived: false }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: walletsQueryKey }),
  });

  return (
    <EmptyState
      icon={WalletIcon}
      tone="teal"
      title={t("home.archivedTitle")}
      actions={
        <>
          {wallets.map((wallet) => (
            <Button
              key={wallet.id}
              variant="secondary"
              className="h-11"
              disabled={restore.isPending}
              onClick={() => restore.mutate(wallet.id)}
            >
              {t("home.restore", { name: wallet.name })}
            </Button>
          ))}

          {restore.isError ? <ErrorNotice message={errorMessageKey(restore.error)} /> : null}
        </>
      }
    >
      {t("home.archivedText")}
    </EmptyState>
  );
}
