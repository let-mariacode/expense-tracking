import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Transaction } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { invalidateMoney, transactionsQueryKey } from "./queries.ts";
import { transactionTitle } from "./view.ts";

/** How far before the refund its purchase is looked for. */
const WINDOW_DAYS = 90;

const DAY_MS = 86_400_000;

/**
 * The optional link of a refund to the purchase it gives money back for (Q22).
 * Only a link: neither amount changes, and the refund still counts as income.
 * Shown for money coming in that is not a transfer.
 */
export function RefundLink(props: { transaction: Transaction }) {
  const { transaction } = props;
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const [picking, setPicking] = useState(false);
  const [choice, setChoice] = useState("");

  const linked = transaction.refund_of_transaction_id;
  const occurred = new Date(transaction.occurred_at).getTime();

  const candidates = useQuery({
    queryKey: [...transactionsQueryKey, "refund-candidates", transaction.id],
    enabled: picking || linked !== null,

    queryFn: () =>
      api.getTransactions(
        {
          type: "expense",
          transfer: "unlinked",
          from: new Date(occurred - WINDOW_DAYS * DAY_MS).toISOString(),
          to: new Date(occurred + DAY_MS).toISOString(),
        },
        null,
      ),
  });

  const save = useMutation({
    mutationFn: (purchaseId: string | null) =>
      api.updateTransaction(transaction.id, { refund_of: purchaseId }),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      setPicking(false);
      setChoice("");
    },
  });

  const describe = (purchase: Transaction) =>
    [
      transactionTitle(purchase, t),
      new Date(purchase.occurred_at).toLocaleDateString(i18n.language, { dateStyle: "medium" }),
      formatMoney(purchase.settlement_amount, purchase.settlement_currency, {
        locale: i18n.language,
        signDisplay: "exceptZero",
      }),
    ].join(" · ");

  const purchase = candidates.data?.transactions.find((row) => row.id === linked);

  return (
    <section className="grid gap-2" aria-label={t("refund.title")}>
      <h3 className="text-13 font-semibold text-muted-foreground">{t("refund.title")}</h3>

      {linked ? (
        <div className="flex items-center justify-between gap-3 rounded-14 bg-sidebar px-4 py-3 text-14">
          <span className="min-w-0 font-semibold">
            {purchase ? describe(purchase) : t("refund.linked")}
          </span>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={save.isPending}
            onClick={() => save.mutate(null)}
          >
            {t("refund.unlink")}
          </Button>
        </div>
      ) : picking ? (
        <div className="grid gap-2">
          {candidates.isSuccess && candidates.data.transactions.length === 0 ? (
            <p className="text-13 text-muted-foreground">
              {t("refund.none", { days: WINDOW_DAYS })}
            </p>
          ) : (
            <NativeSelect
              className="w-full"
              aria-label={t("refund.purchase")}
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
            >
              <NativeSelectOption value="">{t("refund.choose")}</NativeSelectOption>

              {(candidates.data?.transactions ?? []).map((row) => (
                <NativeSelectOption key={row.id} value={row.id}>
                  {describe(row)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={!choice || save.isPending}
              onClick={() => save.mutate(choice)}
            >
              {t("refund.confirm")}
            </Button>

            <Button type="button" size="sm" variant="ghost" onClick={() => setPicking(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          type="button"
          variant="secondary"
          className="justify-self-start"
          onClick={() => setPicking(true)}
        >
          {t("refund.link")}
        </Button>
      )}

      {save.isError ? <ErrorLine>{t(errorMessageKey(save.error))}</ErrorLine> : null}
    </section>
  );
}
