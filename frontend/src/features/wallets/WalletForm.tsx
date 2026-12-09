import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { walletTypeSchema, type Wallet, type WalletType } from "@/api/schemas.ts";
import { useApi } from "@/app/api-context.ts";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Chip } from "@/components/ui/chip.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Segmented } from "@/components/ui/segmented.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { parseAmountInput } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";
import { walletsQueryKey } from "./queries.ts";

/** Where the data comes from. Creating always makes a manual wallet; the others only change the hint. */
type Source = "manual" | "monobank" | "import";

const SOURCES: readonly Source[] = ["manual", "monobank", "import"];

/** A chip of the panel: the picked one has the filled look of the design. */
const chip = (selected: boolean) =>
  cn("px-3.5 py-2", selected && "border-transparent bg-segment-active text-selected-foreground");

const FIELD_LABEL = "text-13 font-semibold text-muted-foreground";

/** Form-field look for the native currency select. */
const SELECT_FIELD = "rounded-12 border-border bg-field px-3.5 text-15 font-semibold";

/**
 * Creates a wallet, or edits `wallet`. The currency is fixed after creation.
 *
 * `panel` is the inline panel of the desktop page (type and source as chips, 46px fields);
 * `dialog` is the content of the dialog and the sheet (segmented controls, 48px fields).
 */
export function WalletForm(props: {
  wallet?: Wallet;
  variant: "panel" | "dialog";
  /** Called after saving, and by the Cancel button (which is shown when this is set). */
  onDone?: () => void;
  /** Called with the new wallet after creating one. */
  onCreated?: (wallet: Wallet) => void;
}) {
  const { wallet, variant } = props;
  const api = useApi();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));
  const currencies = useQuery(currenciesQueryOptions(api));

  const [name, setName] = useState(wallet?.name ?? "");
  const [type, setType] = useState<WalletType>(wallet?.type ?? "bank_card");
  const [chosenCurrency, setCurrency] = useState<string>();
  const [balance, setBalance] = useState(wallet?.initial_balance ?? "0");
  const [source, setSource] = useState<Source>("manual");
  const [invalid, setInvalid] = useState<TranslationKey>();

  const currency = wallet?.currency ?? chosenCurrency ?? me.data?.base_currency ?? "UAH";
  const idPrefix = wallet ? `wallet-${wallet.id}` : `new-wallet-${variant}`;
  const fieldHeight = variant === "panel" ? "h-11.5" : "h-12";

  const save = useMutation({
    mutationFn: (input: { name: string; type: WalletType; initial_balance: string }) =>
      wallet ? api.updateWallet(wallet.id, input) : api.createWallet({ ...input, currency }),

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

  const typeOptions = walletTypeSchema.options.map((option) => ({
    value: option,
    label: t(`wallets.kinds.${option}`),
  }));

  const sourceOptions = SOURCES.map((option) => ({
    value: option,
    label: t(`wallets.source.${option}`),
  }));

  const typeField = (
    <div className="grid gap-2">
      <span className={FIELD_LABEL}>{t("wallets.type")}</span>

      {variant === "panel" ? (
        <fieldset
          aria-label={t("wallets.type")}
          className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0"
        >
          {typeOptions.map((option) => (
            <Chip
              key={option.value}
              variant={type === option.value ? "selected" : "default"}
              className={chip(type === option.value)}
              onClick={() => setType(option.value)}
            >
              {option.label}
            </Chip>
          ))}
        </fieldset>
      ) : (
        <Segmented<WalletType>
          aria-label={t("wallets.type")}
          value={type}
          onValueChange={setType}
          options={typeOptions}
          className="bg-sidebar"
          itemClassName="h-10"
        />
      )}
    </div>
  );

  const sourceField = wallet ? null : (
    <div className="grid gap-2">
      <span className={FIELD_LABEL}>{t("wallets.source.label")}</span>

      {variant === "panel" ? (
        <fieldset
          aria-label={t("wallets.source.label")}
          className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0"
        >
          {sourceOptions.map((option) => (
            <Chip
              key={option.value}
              variant={source === option.value ? "selected" : "default"}
              className={chip(source === option.value)}
              onClick={() => setSource(option.value)}
            >
              {option.label}
            </Chip>
          ))}
        </fieldset>
      ) : (
        <Segmented<Source>
          aria-label={t("wallets.source.label")}
          value={source}
          onValueChange={setSource}
          options={sourceOptions}
          className="bg-sidebar"
          itemClassName="h-10"
        />
      )}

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
        className={fieldHeight}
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
            fieldClassName={cn(SELECT_FIELD, fieldHeight)}
          />
        </div>
      )}

      <div className="grid min-w-35 flex-1 basis-35 content-start gap-1.5">
        <Label htmlFor={`${idPrefix}-balance`}>{t("wallets.initialBalance")}</Label>

        <Input
          id={`${idPrefix}-balance`}
          className={cn(fieldHeight, "tabular-nums")}
          inputMode="decimal"
          value={balance}
          onChange={(event) => setBalance(event.target.value)}
        />
      </div>
    </div>
  );

  const buttonSize = variant === "panel" ? "default" : "lg";

  return (
    <form
      className={cn("grid", variant === "panel" ? "gap-4" : "gap-4.5")}
      onSubmit={onSubmit}
      noValidate
    >
      {nameField}

      {typeField}

      {money}

      {sourceField}

      {error ? <ErrorNotice message={error} /> : null}

      {archive.isError ? <ErrorNotice message={errorMessageKey(archive.error)} /> : null}

      <div className="flex gap-2.5">
        {props.onDone ? (
          <Button
            type="button"
            variant="secondary"
            size={buttonSize}
            className="flex-1"
            onClick={props.onDone}
          >
            {t("wallets.cancel")}
          </Button>
        ) : null}

        <Button
          type="submit"
          size={buttonSize}
          className={variant === "panel" ? "flex-1" : "flex-2"}
          disabled={save.isPending}
        >
          {save.isPending
            ? t("common.saving")
            : wallet
              ? t("common.save")
              : t(variant === "panel" ? "wallets.submit" : "wallets.createSubmit")}
        </Button>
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
