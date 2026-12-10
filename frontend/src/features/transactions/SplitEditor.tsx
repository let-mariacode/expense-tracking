import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { Category, Transaction } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import { errorMessageKey } from "@/lib/api-errors.ts";
import { formatMoney } from "@/lib/money.ts";
import { invalidateMoney } from "./queries.ts";
import { evaluateSplit, initialDrafts, MAX_PARTS, type DraftPart } from "./splits.ts";

const SELECT = "h-12 rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

const LABEL = "text-13 font-semibold text-muted-foreground";

/**
 * Divides one purchase into parts that count toward different categories. The
 * person enters positive amounts; whatever they leave unassigned is shown as a
 * running remainder and stays in the purchase's own category (Q22). The
 * original transaction is never changed.
 */
export function SplitEditor(props: {
  transaction: Transaction;
  categories: readonly Category[];
  onDone(): void;
}) {
  const { transaction } = props;
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const currencies = useQuery(currenciesQueryOptions(api));

  const [drafts, setDrafts] = useState<DraftPart[]>(() => initialDrafts(transaction));

  const minorUnits =
    currencies.data?.find((currency) => currency.code === transaction.settlement_currency)
      ?.minor_units ?? 2;

  const result = evaluateSplit(transaction, drafts, minorUnits);
  const moneyOut = transaction.settlement_amount.startsWith("-");
  const kind = moneyOut ? "expense" : "income";
  const options = props.categories.filter((category) => category.kind === kind);
  const original = props.categories.find((category) => category.id === transaction.category_id);
  const divided = transaction.splits.length > 0;

  const money = (amount: string) =>
    formatMoney(amount, transaction.settlement_currency, { locale: i18n.language });

  const save = useMutation({
    mutationFn: () => api.replaceSplits(transaction.id, result.parts),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      props.onDone();
    },
  });

  const remove = useMutation({
    mutationFn: () => api.removeSplits(transaction.id),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      props.onDone();
    },
  });

  const change = (index: number, patch: Partial<DraftPart>) =>
    setDrafts(drafts.map((draft, at) => (at === index ? { ...draft, ...patch } : draft)));

  const busy = save.isPending || remove.isPending;

  function submit(event: FormEvent) {
    event.preventDefault();

    if (result.problem === null && !busy) save.mutate();
  }

  const failure = save.error ?? remove.error;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4" aria-label={t("splits.title")}>
      <p className="text-14 leading-normal text-muted-foreground">
        {t("splits.intro", { total: money(transaction.settlement_amount.replace("-", "")) })}
      </p>

      <ul className="grid gap-3">
        {drafts.map((draft, index) => (
          <li
            // Rows have no identity of their own; they are only added to and removed from the end.
            key={index}
            className="grid gap-2 rounded-16 border border-border bg-card p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={LABEL}>{t("splits.part", { number: index + 1 })}</span>

              {drafts.length > 2 ? (
                <button
                  type="button"
                  aria-label={t("splits.removePart", { number: index + 1 })}
                  className="flex size-8 items-center justify-center rounded-10 text-muted-foreground outline-hidden hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring"
                  onClick={() => setDrafts(drafts.filter((_, at) => at !== index))}
                >
                  <X aria-hidden className="size-4" />
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap gap-2">
              <Input
                className="shrink grow basis-28"
                inputMode="decimal"
                autoComplete="off"
                placeholder={t("splits.amount")}
                aria-label={t("splits.amountOf", { number: index + 1 })}
                value={draft.amount}
                onChange={(event) => change(index, { amount: event.target.value })}
              />

              <NativeSelect
                className="shrink grow basis-40"
                fieldClassName={SELECT}
                aria-label={t("splits.categoryOf", { number: index + 1 })}
                value={draft.categoryId}
                onChange={(event) => change(index, { categoryId: event.target.value })}
              >
                <NativeSelectOption value="">{t("categories.none")}</NativeSelectOption>

                {options.map((category) => (
                  <NativeSelectOption key={category.id} value={category.id}>
                    {categoryName(category, t)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>

            <Input
              maxLength={200}
              autoComplete="off"
              placeholder={t("splits.note")}
              aria-label={t("splits.noteOf", { number: index + 1 })}
              value={draft.note}
              onChange={(event) => change(index, { note: event.target.value })}
            />
          </li>
        ))}
      </ul>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="justify-self-start"
        disabled={drafts.length >= MAX_PARTS}
        onClick={() => setDrafts([...drafts, { amount: "", categoryId: "", note: "" }])}
      >
        <Plus aria-hidden className="size-4" />

        {t("splits.addPart")}
      </Button>

      <output
        aria-live="polite"
        className="grid gap-0.5 rounded-14 bg-sidebar px-4 py-3 text-14 tabular-nums"
      >
        <span className="font-bold">
          {t("splits.assigned", { amount: money(result.assigned) })}
        </span>

        {result.problem === "over" ? (
          <span className="text-danger-foreground">
            {t("splits.over", { amount: money(result.remainder.replace("-", "")) })}
          </span>
        ) : result.remainder === "0" ? (
          <span className="text-muted-foreground">{t("splits.noRemainder")}</span>
        ) : (
          <span className="text-muted-foreground">
            {t("splits.remainder", {
              amount: money(result.remainder),
              category: original ? categoryName(original, t) : t("categories.none"),
            })}
          </span>
        )}
      </output>

      {result.problem === "invalidAmount" ? (
        <ErrorLine>{t("splits.problems.invalidAmount")}</ErrorLine>
      ) : null}

      {result.problem === "needTwo" ? <ErrorLine>{t("splits.problems.needTwo")}</ErrorLine> : null}

      {result.problem === "tooMany" ? (
        <ErrorLine>{t("splits.problems.tooMany", { max: MAX_PARTS })}</ErrorLine>
      ) : null}

      {failure ? <ErrorLine>{t(errorMessageKey(failure))}</ErrorLine> : null}

      <div className="flex flex-wrap gap-2.5">
        <Button type="submit" className="flex-1" disabled={result.problem !== null || busy}>
          {t("splits.save")}
        </Button>

        {divided ? (
          <Button type="button" variant="secondary" disabled={busy} onClick={() => remove.mutate()}>
            {t("splits.remove")}
          </Button>
        ) : null}

        <Button type="button" variant="ghost" onClick={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </form>
  );
}
