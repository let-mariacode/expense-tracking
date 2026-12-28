import { useState, type FormEvent } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { walletTypeSchema, type Wallet, type WalletType } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import { useMonobankAvailable } from "@/features/monobank/use-monobank-available.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { isAmountTooLarge, parseAmountInput } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";

import { walletsQueryKey } from "./queries.ts";

type Source = "manual" | "monobank" | "import";

const SOURCES: readonly Source[] = ["manual", "monobank", "import"];

const FIELD_LABEL = "text-13 font-semibold text-muted-foreground";

const FIELD_HEIGHT = "h-12";

const SELECT_FIELD = "rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

export function WalletForm(props: {
  wallet?: Wallet;
  onDone?: () => void;
  onCreated?: (wallet: Wallet) => void;
}) {
  const { wallet } = props;

  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));
  const currencies = useQuery(currenciesQueryOptions(api));
  const monobankAvailable = useMonobankAvailable();

  // What the fields were filled from. The wallet itself goes on changing while the form is open.
  const [opened] = useState(wallet);

  const [name, setName] = useState(wallet?.name ?? "");
  const [type, setType] = useState<WalletType>(wallet?.type ?? "bank_card");
  const [chosenCurrency, setCurrency] = useState<string>();
  const [balance, setBalance] = useState(wallet?.initial_balance ?? "0");
  const [source, setSource] = useState<Source>("manual");
  const [invalid, setInvalid] = useState<TranslationKey>();

  const currency = wallet?.currency ?? chosenCurrency ?? me.data?.base_currency ?? "UAH";
  const idPrefix = wallet ? `wallet-${wallet.id}` : "new-wallet";

  /**
   * Only what was edited: a synchronization moves the initial balance, and sending back the one
   * the form was opened with would undo that.
   */
  function changesOf(input: { name: string; type: WalletType; initial_balance: string }) {
    return {
      ...(input.name === opened?.name ? {} : { name: input.name }),
      ...(input.type === opened?.type ? {} : { type: input.type }),
      ...(balance === opened?.initial_balance ? {} : { initial_balance: input.initial_balance }),
    };
  }

  const save = useMutation({
    mutationFn: (input: { name: string; type: WalletType; initial_balance: string }) =>
      wallet
        ? api.updateWallet(wallet.id, changesOf(input))
        : api.createWallet({ ...input, currency }),

    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: walletsQueryKey });

      if (!wallet) {
        setName("");
        setBalance("0");
        props.onCreated?.(saved);
      }

      props.onDone?.();
    },
  });

  const archive = useMutation({
    mutationFn: (archived: boolean) => api.updateWallet(wallet?.id ?? "", { archived }),

    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: walletsQueryKey });

      props.onDone?.();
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

    if (isAmountTooLarge(balance)) {
      setInvalid("validation.amountTooLarge");

      return;
    }

    const initial = parseAmountInput(balance, {
      minorUnits,
      allowNegative: true,
      allowZero: true,
    });

    if (initial === null) {
      setInvalid(minorUnits === 0 ? "validation.balanceInvalidWhole" : "validation.balanceInvalid");

      return;
    }

    setInvalid(undefined);
    save.mutate({ name: name.trim(), type, initial_balance: initial });
  }

  const serverError = save.isError
    ? (Object.values(fieldErrorKeys(save.error))[0] ?? errorMessageKey(save.error))
    : undefined;

  const error = invalid ?? serverError;

  const typeOptions = walletTypeSchema.options.map((option) => ({
    value: option,
    label: t(`wallets.kinds.${option}`),
  }));

  // A Monobank account is not typed in here: it is connected, and its wallet made, on its page.
  const connecting = !wallet && source === "monobank";

  const sourceOptions = SOURCES.filter((option) => option !== "monobank" || monobankAvailable).map(
    (option) => ({
      value: option,
      label: t(`wallets.source.${option}`),
    }),
  );

  const typeField = (
    <div className="grid gap-2">
      <span className={FIELD_LABEL}>{t("wallets.type")}</span>

      <Segmented<WalletType>
        aria-label={t("wallets.type")}
        value={type}
        onValueChange={setType}
        options={typeOptions}
        className="bg-sidebar"
        itemClassName="h-10"
      />
    </div>
  );

  const sourceField = wallet ? null : (
    <div className="grid gap-2">
      <span className={FIELD_LABEL}>{t("wallets.source.label")}</span>

      <Segmented<Source>
        aria-label={t("wallets.source.label")}
        value={source}
        onValueChange={setSource}
        options={sourceOptions}
        className="bg-sidebar"
        itemClassName="h-10"
      />

      {source === "monobank" ? (
        <p className="text-12 leading-normal text-muted-soft">{t("wallets.source.monobankHint")}</p>
      ) : null}
    </div>
  );

  const nameField = (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={`${idPrefix}-name`}>{t("wallets.name")}</Label>

      <Input
        id={`${idPrefix}-name`}
        className={FIELD_HEIGHT}
        value={name}
        maxLength={100}
        onChange={(event) => setName(event.target.value)}
      />
    </div>
  );

  const money = (
    <div className="flex flex-wrap gap-3">
      {wallet ? null : (
        <div className="grid min-w-35 flex-1 basis-35 content-start gap-1.5">
          <Label htmlFor={`${idPrefix}-currency`}>{t("wallets.currency")}</Label>

          <CurrencySelect
            id={`${idPrefix}-currency`}
            value={currency}
            onChange={setCurrency}
            compact
            fieldClassName={cn(SELECT_FIELD, FIELD_HEIGHT)}
          />
        </div>
      )}

      <div className="grid min-w-35 flex-1 basis-35 content-start gap-1.5">
        <Label htmlFor={`${idPrefix}-balance`}>{t("wallets.initialBalance")}</Label>

        <Input
          id={`${idPrefix}-balance`}
          className={cn(FIELD_HEIGHT, "tabular-nums")}
          inputMode="decimal"
          value={balance}
          onChange={(event) => setBalance(event.target.value)}
        />
      </div>
    </div>
  );

  return (
    <form className="grid gap-4.5" onSubmit={onSubmit} noValidate>
      {connecting ? null : (
        <>
          {nameField}

          {typeField}

          {money}
        </>
      )}

      {sourceField}

      {error ? <ErrorNotice message={error} /> : null}

      {archive.isError ? <ErrorNotice message={errorMessageKey(archive.error)} /> : null}

      <div className="flex gap-2.5">
        {props.onDone ? (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="flex-1"
            onClick={props.onDone}
          >
            {t("wallets.cancel")}
          </Button>
        ) : null}

        {connecting ? (
          <Button asChild size="lg" className="flex-2">
            <Link to="/monobank" onClick={props.onDone}>
              {t("wallets.connectMonobank")}
            </Link>
          </Button>
        ) : (
          <Button type="submit" size="lg" className="flex-2" disabled={save.isPending}>
            {save.isPending
              ? t("common.saving")
              : wallet
                ? t("common.save")
                : t("wallets.createSubmit")}
          </Button>
        )}
      </div>

      {wallet ? (
        <Button
          type="button"
          variant="ghost"
          disabled={archive.isPending}
          onClick={() => archive.mutate(!wallet.archived)}
        >
          {wallet.archived ? t("wallets.restore") : t("wallets.archive")}
        </Button>
      ) : null}
    </form>
  );
}
