import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type {
  Category,
  CategoryKind,
  Transaction,
  TransactionInput,
  Wallet,
} from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { Button } from "@/components/ui/button.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { categoryName } from "@/features/categories/category-names.ts";
import { merchantRulesQueryKey } from "@/features/categories/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { parseAmountInput, withoutSign } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { fromLocalInput, toLocalInput } from "@/lib/dates.ts";
import { formatMoney } from "@/lib/money.ts";
import { cn } from "@/lib/utils.ts";
import { invalidateMoney } from "./queries.ts";
import { TransferPicker } from "./TransferPicker.tsx";

type Mode = "expense" | "income" | "transfer";

interface TransactionFormProps {
  /** Wallets that can be chosen. */
  wallets: readonly Wallet[];
  categories: readonly Category[];
  /** The transaction being edited; absent when adding a new one. */
  transaction?: Transaction;
  onDone(): void;
}

const LABEL = "text-13 font-semibold text-muted-foreground";

/** The body of an edit of a bank or imported transaction. */
type CategoryOnlyInput = Pick<TransactionInput, "category_id">;

/**
 * Add or edit a transaction. The person enters positive amounts and picks
 * expense, income or transfer; the API's signed amount is built here, on the
 * strings. Only a manual transaction can be changed in full; for a bank or
 * imported one just the category can be, as before.
 */
export function TransactionForm({
  wallets,
  categories,
  transaction,
  onDone,
}: TransactionFormProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const currencies = useQuery(currenciesQueryOptions(api));

  const editing = transaction !== undefined;
  const locked = editing && transaction.source !== "manual";
  const initialDate = transaction ? toLocalInput(transaction.occurred_at) : "";

  const [mode, setMode] = useState<Mode>(
    transaction && !transaction.amount.startsWith("-") ? "income" : "expense",
  );
  const [amount, setAmount] = useState(transaction ? withoutSign(transaction.amount) : "");
  const [walletId, setWalletId] = useState(transaction?.wallet_id ?? "");
  const [toWalletId, setToWalletId] = useState("");
  /** A transfer between wallets of different currencies: what the other wallet receives. */
  const [received, setReceived] = useState("");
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
  const [pickingTransfer, setPickingTransfer] = useState(false);

  /** The category just chosen by hand, while asking whether to make it a rule. */
  const [offered, setOffered] = useState<Category>();

  const wallet = wallets.find((candidate) => candidate.id === walletId) ?? wallets[0];
  const toWallet = wallets.find((candidate) => candidate.id === toWalletId);
  const currency =
    mode === "transfer"
      ? (wallet?.currency ?? "UAH")
      : (chosenCurrency ?? wallet?.currency ?? "UAH");
  const crossCurrency =
    mode === "transfer" &&
    !editing &&
    wallet !== undefined &&
    toWallet !== undefined &&
    toWallet.currency !== wallet.currency;
  const foreign = mode !== "transfer" && wallet !== undefined && currency !== wallet.currency;
  const isTransfer = transaction ? transaction.transfer_transaction_id !== null : false;
  const kind: CategoryKind = mode === "income" ? "income" : "expense";

  const minorUnits = (code: string) =>
    currencies.data?.find((c) => c.code === code)?.minor_units ?? 2;

  const save = useMutation({
    mutationFn: async (
      input: TransactionInput | CategoryOnlyInput,
    ): Promise<Transaction | undefined> => {
      if (transaction) return api.updateTransaction(transaction.id, input);

      // Only a locked (bank or imported) row sends the category alone, and it is never new.
      if (!("wallet_id" in input)) return undefined;

      if (mode !== "transfer") return api.createTransaction(input);

      // A transfer is two transactions, one out and one in, linked afterwards.
      // If any step fails the ones already made are removed again.
      const created: string[] = [];

      // Between wallets of different currencies the credited amount is typed in, never derived.
      const receivedAmount =
        toWallet && wallet && toWallet.currency !== wallet.currency
          ? (parseAmountInput(received, { minorUnits: minorUnits(toWallet.currency) }) ?? undefined)
          : undefined;

      try {
        const out = await api.createTransaction(input);

        created.push(out.id);

        const incoming = await api.createTransaction({
          wallet_id: toWallet?.id ?? "",
          amount: receivedAmount ?? input.amount.replace("-", ""),
          currency: toWallet?.currency ?? input.currency,
          description: input.description,
        });

        created.push(incoming.id);

        await api.markTransfer(out.id, incoming.id);

        return out;
      } catch (error) {
        await Promise.allSettled(created.map((id) => api.deleteTransaction(id)));

        throw error;
      }
    },

    onSuccess: async (updated, input) => {
      await invalidateMoney(queryClient);

      const category = categories.find((c) => c.id === input.category_id && c.kind === kind);

      // A rule is only ever created when the user says so.
      if (transaction && category && updated?.merchant_key) {
        setOffered(category);

        return;
      }

      onDone();
    },
  });

  const makeRule = useMutation({
    mutationFn: () => api.createMerchantRule(transaction?.id ?? ""),

    onSuccess: async () => {
      await Promise.all([
        invalidateMoney(queryClient),
        queryClient.invalidateQueries({ queryKey: merchantRulesQueryKey }),
      ]);

      onDone();
    },
  });

  const reclassify = useMutation({
    mutationFn: () => api.reclassifyTransaction(transaction?.id ?? ""),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      onDone();
    },
  });

  const unmark = useMutation({
    mutationFn: () => api.unmarkTransfer(transaction?.id ?? ""),

    onSuccess: async () => {
      await invalidateMoney(queryClient);

      onDone();
    },
  });

  /** The request body, or the key of the first problem. */
  function buildInput(): TransactionInput | CategoryOnlyInput | TranslationKey {
    // Bank and imported rows: only the category can change. Any other field in the
    // request, even an unchanged one, is refused by the API (`source_data_immutable`).
    if (locked) {
      return categoryId !== (transaction.category_id ?? "")
        ? { category_id: categoryId || null }
        : {};
    }

    if (!wallet) return "validation.walletRequired";

    if (mode === "transfer" && !editing) {
      if (!toWallet || toWallet.id === wallet.id) return "validation.transferWalletRequired";

      if (toWallet.currency !== wallet.currency) {
        const credited = parseAmountInput(received, { minorUnits: minorUnits(toWallet.currency) });

        if (credited === null) return "validation.transferReceivedInvalid";
      }
    }

    const sign = mode === "income" ? "" : "-";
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
    if (mode !== "transfer" && categoryId !== (transaction?.category_id ?? "")) {
      input.category_id = categoryId || null;
    }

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

  const failure = save.error ?? makeRule.error ?? reclassify.error ?? unmark.error;
  const serverError = failure
    ? (Object.values(fieldErrorKeys(failure))[0] ?? errorMessageKey(failure))
    : undefined;
  const error = invalid ?? serverError;

  const submitLabel = save.isPending
    ? t("common.saving")
    : editing
      ? t("common.save")
      : t(`transactions.dialog.submit.${mode}`);

  const walletOption = (option: Wallet) =>
    `${option.name} · ${formatMoney(option.balance, option.currency, { locale: i18n.language })}`;

  const sign = mode === "income" ? "+" : mode === "expense" ? "−" : "";
  const modes: Mode[] = ["expense", "income", "transfer"];

  if (offered) {
    return (
      <div className="grid gap-3.5">
        <p className="text-14 leading-normal">
          {t("transactions.rule.question", {
            category: categoryName(offered, t),
            merchant: transaction?.merchant_key,
          })}
        </p>

        {error ? <ErrorLine>{t(error)}</ErrorLine> : null}

        <div className="flex gap-2.5">
          <Button size="lg" variant="secondary" className="flex-1" onClick={onDone}>
            {t("transactions.rule.onlyThis")}
          </Button>

          <Button
            size="lg"
            className="flex-2"
            disabled={makeRule.isPending}
            onClick={() => makeRule.mutate()}
          >
            {t("transactions.rule.apply")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form className="grid gap-5" onSubmit={onSubmit} noValidate>
      {!editing || !locked ? (
        <Segmented<Mode>
          aria-label={t("transactions.type")}
          value={mode}
          onValueChange={setMode}
          className="bg-sidebar"
          options={(editing ? modes.filter((m) => m !== "transfer") : modes).map((m) => ({
            value: m,
            label: t(`transactions.dialog.modes.${m}`),
          }))}
        />
      ) : null}

      {!locked ? (
        <div className="flex items-center gap-3">
          <label htmlFor="tx-amount" className="sr-only">
            {t("transactions.amount")}
          </label>

          <div className="flex min-w-0 flex-1 items-baseline gap-1.5 rounded-12 focus-within:outline-2 focus-within:outline-solid focus-within:outline-offset-4 focus-within:outline-ring">
            <span
              aria-hidden
              className={cn(
                "text-44 font-extrabold tabular-nums",
                mode === "income" && "text-income",
              )}
            >
              {sign}
            </span>

            <input
              id="tx-amount"
              inputMode="decimal"
              autoComplete="off"
              placeholder="0"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="w-full min-w-0 bg-transparent text-44 font-extrabold tracking-brand tabular-nums outline-hidden placeholder:text-muted-soft"
            />
          </div>

          {mode === "transfer" ? (
            <span className="rounded-pill bg-segment-active px-3 py-2 text-14 font-bold">
              {currency}
            </span>
          ) : (
            <div>
              <label htmlFor="tx-currency" className="sr-only">
                {t("transactions.currency")}
              </label>

              <CurrencySelect
                id="tx-currency"
                value={currency}
                onChange={setCurrency}
                compact
                className="h-9 w-24 rounded-pill border-0 bg-segment-active px-3 text-14 font-bold"
              />
            </div>
          )}
        </div>
      ) : null}

      <div className="grid gap-1.5">
        <label htmlFor="tx-wallet" className={LABEL}>
          {t("transactions.wallet")}
        </label>

        <NativeSelect
          id="tx-wallet"
          className="w-full"
          value={wallet?.id ?? ""}
          disabled={locked}
          onChange={(event) => {
            setWalletId(event.target.value);

            // A new transaction follows the wallet's currency.
            if (!transaction) setCurrency(undefined);
          }}
        >
          {wallets.map((option) => (
            <NativeSelectOption key={option.id} value={option.id}>
              {walletOption(option)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      {foreign && wallet ? (
        <div className="grid gap-1.5">
          <label htmlFor="tx-charged" className={LABEL}>
            {t("transactions.charged", { currency: wallet.currency })}
          </label>

          <Input
            id="tx-charged"
            inputMode="decimal"
            autoComplete="off"
            value={charged}
            onChange={(event) => setCharged(event.target.value)}
          />
        </div>
      ) : null}

      {mode === "transfer" && !editing ? (
        <div className="grid gap-1.5">
          <label htmlFor="tx-to-wallet" className={LABEL}>
            {t("transactions.dialog.toWallet")}
          </label>

          <NativeSelect
            id="tx-to-wallet"
            className="w-full"
            value={toWalletId}
            onChange={(event) => setToWalletId(event.target.value)}
          >
            <NativeSelectOption value="">
              {t("transactions.transfer.chooseWallet")}
            </NativeSelectOption>

            {wallets
              .filter((option) => option.id !== wallet?.id)
              .map((option) => (
                <NativeSelectOption key={option.id} value={option.id}>
                  {walletOption(option)}
                </NativeSelectOption>
              ))}
          </NativeSelect>

          <p className="text-12 text-muted-soft">{t("transactions.dialog.transferHint")}</p>
        </div>
      ) : null}

      {crossCurrency && toWallet ? (
        <div className="grid gap-1.5">
          <label htmlFor="tx-received" className={LABEL}>
            {t("transactions.dialog.received", { currency: toWallet.currency })}
          </label>

          <Input
            id="tx-received"
            inputMode="decimal"
            autoComplete="off"
            value={received}
            onChange={(event) => setReceived(event.target.value)}
          />

          <p className="text-12 text-muted-soft">{t("transactions.dialog.receivedHint")}</p>
        </div>
      ) : null}

      {mode !== "transfer" ? (
        <div className="grid gap-2">
          <span className={LABEL}>{t("transactions.category")}</span>

          <div className="flex flex-wrap gap-2">
            {categories
              .filter((category) => category.kind === kind)
              .map((category) => (
                <Chip
                  key={category.id}
                  variant={categoryId === category.id ? "selected" : "default"}
                  onClick={() => setCategoryId(categoryId === category.id ? "" : category.id)}
                >
                  {categoryName(category, t)}
                </Chip>
              ))}
          </div>

          <p className="text-12 leading-normal text-muted-soft">
            {t("transactions.dialog.categoryHint")}
          </p>
        </div>
      ) : null}

      {!locked ? (
        <div className="flex flex-wrap gap-3">
          <div className="grid shrink grow basis-35 content-start gap-1.5">
            <label htmlFor="tx-date" className={LABEL}>
              {t("transactions.date")}
            </label>

            <Input
              id="tx-date"
              type="datetime-local"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />

            {!editing ? (
              <p className="text-12 text-muted-soft">{t("transactions.dateHint")}</p>
            ) : null}
          </div>

          <div className="grid shrink-0 grow-2 basis-50 content-start gap-1.5">
            <label htmlFor="tx-description" className={LABEL}>
              {t("transactions.description")}
            </label>

            <Input
              id="tx-description"
              value={description}
              maxLength={500}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      {error ? <ErrorLine>{t(error)}</ErrorLine> : null}

      <div className="flex gap-2.5">
        <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={onDone}>
          {t("common.cancel")}
        </Button>

        <Button type="submit" size="lg" className="flex-2" disabled={save.isPending}>
          {submitLabel}
        </Button>
      </div>

      {editing ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {transaction.merchant_key ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={reclassify.isPending}
              onClick={() => reclassify.mutate()}
            >
              {t("transactions.reclassify")}
            </Button>
          ) : null}

          {isTransfer ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={unmark.isPending}
              onClick={() => unmark.mutate()}
            >
              {t("transactions.transfer.unmark")}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPickingTransfer(true)}
            >
              {t("transactions.transfer.mark")}
            </Button>
          )}
        </div>
      ) : null}

      {editing && pickingTransfer && !isTransfer ? (
        <TransferPicker
          transaction={transaction}
          wallets={wallets}
          onDone={() => {
            setPickingTransfer(false);
            onDone();
          }}
        />
      ) : null}
    </form>
  );
}
