import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { walletTypeSchema, type Wallet, type WalletType } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Field } from "@/components/Field.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { parseAmountInput } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { walletsQueryKey } from "./queries.ts";

/** Creates a wallet, or edits `wallet`. The currency is fixed after creation. */
export function WalletForm({ wallet, onDone }: { wallet?: Wallet; onDone?: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));
  const currencies = useQuery(currenciesQueryOptions(api));

  const [name, setName] = useState(wallet?.name ?? "");
  const [type, setType] = useState<WalletType>(wallet?.type ?? "bank_card");
  const [chosenCurrency, setCurrency] = useState<string>();
  const [balance, setBalance] = useState(wallet?.initial_balance ?? "0");
  const [invalid, setInvalid] = useState<TranslationKey>();

  const currency = wallet?.currency ?? chosenCurrency ?? me.data?.base_currency ?? "UAH";
  const idPrefix = wallet ? `wallet-${wallet.id}` : "new-wallet";

  const save = useMutation({
    mutationFn: (input: { name: string; type: WalletType; initial_balance: string }) =>
      wallet ? api.updateWallet(wallet.id, input) : api.createWallet({ ...input, currency }),

    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: walletsQueryKey });

      if (!wallet) {
        setName("");
        setBalance("0");
      }

      onDone?.();
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.reset();

    if (!name.trim()) {
      setInvalid("validation.nameRequired");
      return;
    }

    const minorUnits = currencies.data?.find((c) => c.code === currency)?.minor_units ?? 2;

    const initial = parseAmountInput(balance, {
      minorUnits,
      allowNegative: true,
      allowZero: true,
    });

    if (initial === null) {
      setInvalid("validation.balanceInvalid");
      return;
    }

    setInvalid(undefined);
    save.mutate({ name: name.trim(), type, initial_balance: initial });
  }

  const serverError = save.isError
    ? (Object.values(fieldErrorKeys(save.error))[0] ?? errorMessageKey(save.error))
    : undefined;

  const error = invalid ?? serverError;

  return (
    <form className="grid gap-4" onSubmit={onSubmit} noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`${idPrefix}-name`} label={t("wallets.name")}>
          <Input
            id={`${idPrefix}-name`}
            value={name}
            maxLength={100}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>

        <Field id={`${idPrefix}-type`} label={t("wallets.type")}>
          <NativeSelect
            id={`${idPrefix}-type`}
            className="w-full"
            value={type}
            onChange={(event) => setType(walletTypeSchema.parse(event.target.value))}
          >
            {walletTypeSchema.options.map((option) => (
              <NativeSelectOption key={option} value={option}>
                {t(`wallets.types.${option}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>

        {wallet ? null : (
          <Field id={`${idPrefix}-currency`} label={t("wallets.currency")}>
            <CurrencySelect id={`${idPrefix}-currency`} value={currency} onChange={setCurrency} />
          </Field>
        )}

        <Field id={`${idPrefix}-balance`} label={t("wallets.initialBalance")}>
          <Input
            id={`${idPrefix}-balance`}
            inputMode="decimal"
            value={balance}
            onChange={(event) => setBalance(event.target.value)}
          />
        </Field>
      </div>

      {error ? <ErrorNotice message={error} /> : null}

      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending
            ? t("common.saving")
            : wallet
              ? t("common.save")
              : t("wallets.createSubmit")}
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
