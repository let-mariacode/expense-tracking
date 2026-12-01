import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  categoryKindSchema,
  type Category,
  type CategoryKind,
  type Transaction,
  type TransactionInput,
  type Wallet,
} from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { CategoryOptions } from "@/features/categories/CategoryOptions.tsx";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { parseAmountInput, withoutSign } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { fromLocalInput, toLocalInput } from "@/lib/dates.ts";
import { invalidateMoney } from "./queries.ts";

interface TransactionFormProps {
  /** Wallets that can be chosen. */
  wallets: readonly Wallet[];
  categories: readonly Category[];
  /** The manual transaction being edited; absent when adding a new one. */
  transaction?: Transaction;
  onDone?: () => void;
}

/**
 * The person enters positive amounts and picks "expense" or "income"; the
 * API's signed amount is built here, on the strings.
 */
export function TransactionForm({
  wallets,
  categories,
  transaction,
  onDone,
}: TransactionFormProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const currencies = useQuery(currenciesQueryOptions(api));

  const initialDate = transaction ? toLocalInput(transaction.occurred_at) : "";

  const [type, setType] = useState<CategoryKind>(
    transaction && !transaction.amount.startsWith("-") ? "income" : "expense",
  );
  const [amount, setAmount] = useState(transaction ? withoutSign(transaction.amount) : "");
  const [walletId, setWalletId] = useState(transaction?.wallet_id ?? "");
  const [chosenCurrency, setCurrency] = useState(transaction?.currency);
  const [charged, setCharged] = useState(
    transaction && transaction.currency !== transaction.settlement_currency
      ? withoutSign(transaction.settlement_amount)
      : "",
  );
  const [categoryId, setCategoryId] = useState(transaction?.category_id ?? "");
  const [date, setDate] = useState(initialDate);
  const [description, setDescription] = useState(transaction?.description ?? "");
  const [invalid, setInvalid] = useState<TranslationKey>();

  const wallet = wallets.find((candidate) => candidate.id === walletId) ?? wallets[0];
  const currency = chosenCurrency ?? wallet?.currency ?? "UAH";
  const foreign = wallet !== undefined && currency !== wallet.currency;
  const idPrefix = transaction ? `tx-${transaction.id}` : "new-tx";

  const save = useMutation({
    mutationFn: (input: TransactionInput) =>
      transaction ? api.updateTransaction(transaction.id, input) : api.createTransaction(input),

    onSuccess: async () => {
      if (!transaction) {
        setAmount("");
        setCharged("");
        setCategoryId("");
        setDate("");
        setDescription("");
      }

      await invalidateMoney(queryClient);

      onDone?.();
    },
  });

  const minorUnits = (code: string) =>
    currencies.data?.find((c) => c.code === code)?.minor_units ?? 2;

  /** The request body, or the key of the first problem. */
  function buildInput(): TransactionInput | TranslationKey {
    if (!wallet) return "validation.walletRequired";

    const sign = type === "expense" ? "-" : "";
    const parsed = parseAmountInput(amount, { minorUnits: minorUnits(currency) });

    if (parsed === null) return "validation.amountInvalid";

    const input: TransactionInput = {
      wallet_id: wallet.id,
      amount: `${sign}${parsed}`,
      currency,
      description,
    };

    if (foreign) {
      const settlement = parseAmountInput(charged, { minorUnits: minorUnits(wallet.currency) });

      if (settlement === null) return "validation.settlementInvalid";

      input.settlement_amount = `${sign}${settlement}`;
    }

    // Sent only when changed: an unchanged category must not count as a manual choice.
    if (categoryId !== (transaction?.category_id ?? "")) input.category_id = categoryId || null;

    // Sent only when changed: the input has no seconds, so resending would drop them.
    if (date !== initialDate) {
      const instant = fromLocalInput(date);

      if (instant === null) return "validation.dateInvalid";

      input.occurred_at = instant;
    }

    return input;
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.reset();

    const input = buildInput();

    if (typeof input === "string") {
      setInvalid(input);
      return;
    }

    setInvalid(undefined);
    save.mutate(input);
  }

  const serverError = save.isError
    ? (Object.values(fieldErrorKeys(save.error))[0] ?? errorMessageKey(save.error))
    : undefined;

  const error = invalid ?? serverError;

  return (
    <form className="grid gap-4" onSubmit={onSubmit} noValidate>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id={`${idPrefix}-type`} label={t("transactions.type")}>
          <NativeSelect
            id={`${idPrefix}-type`}
            className="w-full"
            value={type}
            onChange={(event) => setType(categoryKindSchema.parse(event.target.value))}
          >
            {categoryKindSchema.options.toReversed().map((option) => (
              <NativeSelectOption key={option} value={option}>
                {t(`categories.kinds.${option}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>

        <Field id={`${idPrefix}-amount`} label={t("transactions.amount")}>
          <Input
            id={`${idPrefix}-amount`}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>

        <Field id={`${idPrefix}-currency`} label={t("transactions.currency")}>
          <CurrencySelect id={`${idPrefix}-currency`} value={currency} onChange={setCurrency} />
        </Field>

        <Field id={`${idPrefix}-wallet`} label={t("transactions.wallet")}>
          <NativeSelect
            id={`${idPrefix}-wallet`}
            className="w-full"
            value={wallet?.id ?? ""}
            onChange={(event) => {
              setWalletId(event.target.value);

              // A new transaction follows the wallet's currency.
              if (!transaction) setCurrency(undefined);
            }}
          >
            {wallets.map((option) => (
              <NativeSelectOption key={option.id} value={option.id}>
                {option.name} ({option.currency})
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>

        {foreign ? (
          <Field
            id={`${idPrefix}-charged`}
            label={t("transactions.charged", { currency: wallet.currency })}
          >
            <Input
              id={`${idPrefix}-charged`}
              inputMode="decimal"
              autoComplete="off"
              value={charged}
              onChange={(event) => setCharged(event.target.value)}
            />
          </Field>
        ) : null}

        <Field id={`${idPrefix}-category`} label={t("transactions.category")}>
          <NativeSelect
            id={`${idPrefix}-category`}
            className="w-full"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            <NativeSelectOption value="">{t("categories.none")}</NativeSelectOption>
            <CategoryOptions categories={categories} first={type} />
          </NativeSelect>
        </Field>

        <Field
          id={`${idPrefix}-date`}
          label={t("transactions.date")}
          {...(transaction ? {} : { hint: t("transactions.dateHint") })}
        >
          <Input
            id={`${idPrefix}-date`}
            type="datetime-local"
            value={date}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
      </div>

      <Field id={`${idPrefix}-description`} label={t("transactions.description")}>
        <Input
          id={`${idPrefix}-description`}
          value={description}
          maxLength={500}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>

      {error ? <ErrorNotice message={error} /> : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {transaction
            ? save.isPending
              ? t("common.saving")
              : t("common.save")
            : save.isPending
              ? t("common.adding")
              : t("transactions.add")}
        </Button>

        {onDone ? (
          <Button type="button" variant="outline" onClick={onDone}>
            {t("common.cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
