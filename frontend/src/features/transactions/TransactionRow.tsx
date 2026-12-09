import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Category, Transaction, Wallet } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ConfirmButton } from "@/components/ConfirmButton.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { CategoryOptions } from "@/features/categories/CategoryOptions.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { merchantRulesQueryKey } from "@/features/categories/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { ConvertedAmount } from "@/features/currencies/ConvertedAmount.tsx";
import { invalidateMoney } from "./queries.ts";
import { TransactionForm } from "./TransactionForm.tsx";
import { TransferPicker } from "./TransferPicker.tsx";

export function TransactionRow({
  transaction,
  wallets,
  categories,
}: {
  transaction: Transaction;
  wallets: readonly Wallet[];
  categories: readonly Category[];
}) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [pickingTransfer, setPickingTransfer] = useState(false);

  /** The category just chosen by hand, while asking whether to make it a rule. */
  const [offered, setOffered] = useState<Category>();

  const recategorize = useMutation({
    mutationFn: (categoryId: string | null) =>
      api.updateTransaction(transaction.id, { category_id: categoryId }),

    onSuccess: (updated, categoryId) => {
      const kind = transaction.settlement_amount.startsWith("-") ? "expense" : "income";
      const category = categories.find((c) => c.id === categoryId && c.kind === kind);

      // A rule is only ever created when the user says so.
      setOffered(updated.merchant_key ? category : undefined);

      return invalidateMoney(queryClient);
    },
  });

  const makeRule = useMutation({
    mutationFn: () => api.createMerchantRule(transaction.id),

    onSuccess: () => {
      setOffered(undefined);

      return Promise.all([
        invalidateMoney(queryClient),
        queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
      ]);
    },
  });

  const reclassify = useMutation({
    mutationFn: () => api.reclassifyTransaction(transaction.id),

    onSuccess: () => {
      setOffered(undefined);

      return invalidateMoney(queryClient);
    },
  });

  const remove = useMutation({
    mutationFn: () => api.deleteTransaction(transaction.id),
    onSuccess: () => invalidateMoney(queryClient),
  });

  const unmark = useMutation({
    mutationFn: () => api.unmarkTransfer(transaction.id),
    onSuccess: () => invalidateMoney(queryClient),
  });

  const wallet = wallets.find((candidate) => candidate.id === transaction.wallet_id);
  const title = transaction.description.trim() || t("transactions.noDescription");
  const failure =
    recategorize.error ?? makeRule.error ?? reclassify.error ?? remove.error ?? unmark.error;
  const isTransfer = transaction.transfer_transaction_id !== null;

  const money = (amount: string, currency: string) =>
    formatMoney(amount, currency, { locale: i18n.language, signDisplay: "exceptZero" });

  if (editing) {
    return (
      <li className="grid gap-3 py-4">
        <h3 className="font-medium">{t("transactions.editTitle")}</h3>

        <TransactionForm
          transaction={transaction}
          // Its own wallet stays selectable even when archived.
          wallets={wallets.filter((w) => !w.archived || w.id === transaction.wallet_id)}
          categories={categories}
          onDone={() => setEditing(false)}
        />
      </li>
    );
  }

  return (
    <li className="grid gap-2 py-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium break-words">
            {title}
            {isTransfer ? (
              <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">
                {t("transactions.transfer.badge")}
              </span>
            ) : null}
          </p>

          <p className="text-xs text-muted-foreground">
            {new Date(transaction.occurred_at).toLocaleString(i18n.language, {
              dateStyle: "medium",
              timeStyle: "short",
            })}
            {wallet ? ` · ${wallet.name}` : null}
            {transaction.source === "manual"
              ? null
              : ` · ${t(`transactions.sources.${transaction.source}`)}`}
          </p>
        </div>

        <div className="text-right tabular-nums">
          <p className="font-semibold">
            {money(transaction.settlement_amount, transaction.settlement_currency)}
          </p>

          {transaction.currency === transaction.settlement_currency ? null : (
            <p className="text-xs text-muted-foreground">
              {money(transaction.amount, transaction.currency)}
            </p>
          )}

          {transaction.converted ? (
            <ConvertedAmount
              conversion={transaction.converted}
              originalCurrency={transaction.settlement_currency}
            />
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          size="sm"
          aria-label={t("transactions.categoryFor", { name: title })}
          value={transaction.category_id ?? ""}
          disabled={recategorize.isPending}
          onChange={(event) => recategorize.mutate(event.target.value || null)}
        >
          <NativeSelectOption value="">{t("categories.none")}</NativeSelectOption>
          <CategoryOptions
            categories={categories}
            first={transaction.amount.startsWith("-") ? "expense" : "income"}
          />
        </NativeSelect>

        {transaction.category_id && transaction.category_source ? (
          <span className="text-xs text-muted-foreground">
            {t(`transactions.categorySources.${transaction.category_source}`)}
          </span>
        ) : null}

        {transaction.merchant_key ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={reclassify.isPending}
            onClick={() => reclassify.mutate()}
          >
            {t("transactions.reclassify")}
          </Button>
        ) : null}

        {transaction.source === "manual" ? (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            {t("common.edit")}
          </Button>
        ) : null}

        {isTransfer ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={unmark.isPending}
            onClick={() => unmark.mutate()}
          >
            {t("transactions.transfer.unmark")}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setPickingTransfer(true)}>
            {t("transactions.transfer.mark")}
          </Button>
        )}

        <ConfirmButton
          label={t("common.delete")}
          question={t("transactions.deleteConfirm")}
          disabled={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
      </div>

      {offered ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p>
            {t("transactions.rule.question", {
              category: categoryName(offered, t),
              merchant: transaction.merchant_key,
            })}
          </p>

          <Button size="sm" disabled={makeRule.isPending} onClick={() => makeRule.mutate()}>
            {t("transactions.rule.apply")}
          </Button>

          <Button variant="outline" size="sm" onClick={() => setOffered(undefined)}>
            {t("transactions.rule.onlyThis")}
          </Button>
        </div>
      ) : null}

      {pickingTransfer && !isTransfer ? (
        <TransferPicker
          transaction={transaction}
          wallets={wallets}
          onDone={() => setPickingTransfer(false)}
        />
      ) : null}

      {failure ? <ErrorNotice message={errorMessageKey(failure)} /> : null}
    </li>
  );
}
