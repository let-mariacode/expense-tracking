import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Transaction, Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { invalidateMoney, transactionsQueryKey } from "./queries.ts";

/** How far from the transaction the other side of a transfer is looked for. */
const WINDOW_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * Picks the other side of an internal transfer (Q12: marked by hand, nothing is
 * matched automatically). Offers the not-yet-linked transactions of the opposite
 * direction in the other wallets within a week of this one.
 */
export function TransferPicker(props: {
  transaction: Transaction;
  wallets: readonly Wallet[];
  onDone(): void;
}) {
  const { transaction } = props;
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const [choice, setChoice] = useState("");

  const moneyOut = transaction.settlement_amount.startsWith("-");
  const occurred = new Date(transaction.occurred_at).getTime();

  const candidates = useQuery({
    queryKey: [...transactionsQueryKey, "transfer-candidates", transaction.id],

    queryFn: () =>
      api.getTransactions(
        {
          type: moneyOut ? "income" : "expense",
          transfer: "unlinked",
          from: new Date(occurred - WINDOW_DAYS * DAY_MS).toISOString(),
          to: new Date(occurred + WINDOW_DAYS * DAY_MS).toISOString(),
        },
        null,
      ),
  });

  const link = useMutation({
    mutationFn: () => api.markTransfer(transaction.id, choice),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      props.onDone();
    },
  });

  const sameAmount = (candidate: Transaction) =>
    candidate.settlement_currency === transaction.settlement_currency &&
    candidate.settlement_amount.replace("-", "") === transaction.settlement_amount.replace("-", "");

  // The same amount in the same currency is the likeliest other side: list it first.
  const options = (candidates.data?.transactions ?? [])
    .filter((candidate) => candidate.wallet_id !== transaction.wallet_id)
    .toSorted((a, b) => Number(sameAmount(b)) - Number(sameAmount(a)));

  const describe = (candidate: Transaction) => {
    const wallet = props.wallets.find((item) => item.id === candidate.wallet_id);

    return [
      new Date(candidate.occurred_at).toLocaleDateString(i18n.language, { dateStyle: "medium" }),
      wallet?.name,
      candidate.description.trim() || t("transactions.noDescription"),
      formatMoney(candidate.settlement_amount, candidate.settlement_currency, {
        locale: i18n.language,
        signDisplay: "exceptZero",
      }),
    ]
      .filter(Boolean)
      .join(" · ");
  };

  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <p className="text-sm font-medium">{t("transactions.transfer.pickTitle")}</p>

      <p className="text-xs text-muted-foreground">
        {t(moneyOut ? "transactions.transfer.pickIn" : "transactions.transfer.pickOut", {
          days: WINDOW_DAYS,
        })}
      </p>

      {candidates.isPending ? (
        <output className="text-sm text-muted-foreground">{t("common.loading")}</output>
      ) : null}

      {candidates.isError ? (
        <ErrorNotice
          message="transactions.loadError"
          detail={errorMessageKey(candidates.error)}
          onRetry={() => void candidates.refetch()}
        />
      ) : null}

      {candidates.isSuccess && options.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("transactions.transfer.noCandidates")}</p>
      ) : null}

      {options.length > 0 ? (
        <NativeSelect
          size="sm"
          className="max-w-full"
          aria-label={t("transactions.transfer.counterpart")}
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
        >
          <NativeSelectOption value="">{t("transactions.transfer.choose")}</NativeSelectOption>

          {options.map((candidate) => (
            <NativeSelectOption key={candidate.id} value={candidate.id}>
              {describe(candidate)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}

      {link.isError ? <ErrorNotice message={errorMessageKey(link.error)} /> : null}

      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!choice || link.isPending}
          onClick={() => link.mutate()}
        >
          {t("transactions.transfer.confirm")}
        </Button>

        <Button type="button" size="sm" variant="ghost" onClick={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}
