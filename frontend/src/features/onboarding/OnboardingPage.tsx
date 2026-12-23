import { useState, type FormEvent, type ReactNode } from "react";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { useApi } from "@/app/api-context.ts";
import { BrandRow } from "@/components/BrandRow.tsx";
import { ErrorNotice } from "@/components/ErrorNotice.tsx";
import { Button } from "@/components/ui/button.tsx";
import { ErrorLine } from "@/components/ui/error-state.tsx";
import { Input } from "@/components/ui/input.tsx";
import { AiConsentDialog } from "@/features/auth/AiConsentDialog.tsx";
import { meQueryOptions } from "@/features/auth/queries.ts";
import { CurrencySelect } from "@/features/currencies/CurrencySelect.tsx";
import { currenciesQueryOptions } from "@/features/currencies/queries.ts";
import { useMonobankAvailable } from "@/features/monobank/use-monobank-available.ts";
import { walletsQueryKey } from "@/features/wallets/queries.ts";
import type { TranslationKey } from "@/i18n/index.ts";
import { isAmountTooLarge, parseAmountInput } from "@/lib/amount-input.ts";
import { errorMessageKey, fieldErrorKeys } from "@/lib/api-errors.ts";
import { cn } from "@/lib/utils.ts";

import { finishOnboarding, ONBOARDING_METHODS, type OnboardingMethod } from "./onboarding-flag.ts";

type Step = 1 | 2 | 3;

const METHOD_STYLE: Record<OnboardingMethod, string> = {
  monobank: "bg-accent-from/18 text-accent-from",
  imports: "bg-indigo/18 text-indigo",
  manual: "bg-chart-3/18 text-chart-3",
};

function Dots({ step }: { step: Step }) {
  return (
    <div className="flex justify-center gap-2" aria-hidden>
      {([1, 2, 3] as const).map((dot) => (
        <span
          key={dot}
          className={cn(
            "h-2 rounded-pill",
            dot === step ? "w-7" : "w-2",
            dot <= step ? "bg-accent-from" : "bg-border-strong",
          )}
        />
      ))}
    </div>
  );
}

function StepHeader(props: { title: string; description: string }) {
  return (
    <div>
      <h1 className="text-26 font-extrabold tracking-brand">{props.title}</h1>

      <p className="mt-2 text-14 leading-normal text-muted-foreground">{props.description}</p>
    </div>
  );
}

function Labelled(props: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={props.id} className="text-13 font-semibold text-muted-foreground">
        {props.label}
      </label>

      {props.children}

      {props.error ? <ErrorLine>{props.error}</ErrorLine> : null}
    </div>
  );
}

export function OnboardingPage() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  const me = useQuery(meQueryOptions(api));
  const currencies = useQuery(currenciesQueryOptions(api));
  const monobankAvailable = useMonobankAvailable();

  const [step, setStep] = useState<Step>(1);
  const [name, setName] = useState("");
  const [chosenCurrency, setCurrency] = useState<string>();
  const [balance, setBalance] = useState("0");
  const [invalid, setInvalid] = useState<TranslationKey>();
  const [createdName, setCreatedName] = useState<string>();
  const [methods, setMethods] = useState<readonly OnboardingMethod[]>([]);

  const currency = chosenCurrency ?? me.data?.base_currency ?? "UAH";

  const create = useMutation({
    mutationFn: (input: { name: string; initial_balance: string }) =>
      api.createWallet({ ...input, type: "bank_card", currency }),

    onSuccess: async (_wallet, input) => {
      await queryClient.invalidateQueries({ queryKey: walletsQueryKey });

      setCreatedName(input.name);
      setStep(2);
    },
  });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (createdName) {
      setStep(2);

      return;
    }

    create.reset();

    if (!name.trim()) {
      setInvalid("validation.nameRequired");

      return;
    }

    const minorUnits = currencies.data?.find((c) => c.code === currency)?.minor_units ?? 2;

    if (isAmountTooLarge(balance)) {
      setInvalid("validation.amountTooLarge");

      return;
    }

    const initial = parseAmountInput(balance, { minorUnits, allowNegative: true, allowZero: true });

    if (initial === null) {
      setInvalid(minorUnits === 0 ? "validation.balanceInvalidWhole" : "validation.balanceInvalid");

      return;
    }

    setInvalid(undefined);
    create.mutate({ name: name.trim(), initial_balance: initial });
  }

  function toggle(method: OnboardingMethod) {
    setMethods((current) =>
      current.includes(method) ? current.filter((m) => m !== method) : [...current, method],
    );
  }

  async function finish() {
    if (me.data) finishOnboarding(me.data.id, methods);

    await router.navigate({ to: "/" });
  }

  const serverError = create.isError
    ? (Object.values(fieldErrorKeys(create.error))[0] ?? errorMessageKey(create.error))
    : undefined;

  const error = invalid ?? serverError;

  return (
    <main className="flex min-h-svh flex-col items-center gap-5 bg-background px-5 pt-10 pb-6 text-foreground sm:gap-6 sm:px-4 sm:py-10">
      <BrandRow />

      <div className="flex w-full max-w-140 flex-col gap-5.5 sm:rounded-24 sm:border sm:border-border sm:bg-card sm:p-8">
        <Dots step={step} />

        {step === 1 ? (
          <form className="flex flex-col gap-5.5" onSubmit={onSubmit} noValidate>
            <StepHeader
              title={t("onboarding.wallet.title")}
              description={t("onboarding.wallet.description")}
            />

            <Labelled id="onboarding-name" label={t("onboarding.wallet.name")}>
              <Input
                id="onboarding-name"
                value={name}
                maxLength={100}
                placeholder={t("onboarding.wallet.namePlaceholder")}
                disabled={createdName !== undefined}
                onChange={(event) => setName(event.target.value)}
              />
            </Labelled>

            <div className="flex flex-wrap gap-3">
              <div className="shrink grow basis-35">
                <Labelled id="onboarding-currency" label={t("onboarding.wallet.currency")}>
                  <CurrencySelect
                    id="onboarding-currency"
                    value={currency}
                    onChange={setCurrency}
                    disabled={createdName !== undefined}
                  />
                </Labelled>
              </div>

              <div className="shrink grow basis-35">
                <Labelled id="onboarding-balance" label={t("onboarding.wallet.balance")}>
                  <Input
                    id="onboarding-balance"
                    inputMode="decimal"
                    value={balance}
                    disabled={createdName !== undefined}
                    onChange={(event) => setBalance(event.target.value)}
                  />
                </Labelled>
              </div>
            </div>

            {error ? <ErrorNotice message={error} /> : null}

            <Button type="submit" size="lg" disabled={create.isPending}>
              {create.isPending ? t("common.saving") : t("onboarding.next")}
            </Button>
          </form>
        ) : null}

        {step === 2 ? (
          <>
            <StepHeader
              title={t("onboarding.methods.title")}
              description={t("onboarding.methods.description")}
            />

            <div className="flex flex-col gap-3">
              {ONBOARDING_METHODS.filter(
                (method) => method !== "monobank" || monobankAvailable,
              ).map((method) => {
                const title = t(`onboarding.methods.${method}.title`);
                const selected = methods.includes(method);

                return (
                  <button
                    key={method}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggle(method)}
                    className={cn(
                      "flex items-center gap-3.5 rounded-16 p-4 text-left outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring",
                      selected
                        ? "border-thick border-primary bg-accent-from/10"
                        : "border border-border bg-sidebar",
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-11 shrink-0 items-center justify-center rounded-14 font-extrabold",
                        METHOD_STYLE[method],
                      )}
                    >
                      {title.charAt(0)}
                    </span>

                    <span className="grid gap-0.5">
                      <span className="text-15 font-extrabold">{title}</span>

                      <span className="text-13 leading-note text-muted-foreground">
                        {t(`onboarding.methods.${method}.description`)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col items-center gap-3.5 py-5 text-center">
            <span
              aria-hidden
              className="flex size-18 items-center justify-center rounded-24 bg-gradient-accent text-on-gradient"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2.6}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-8.5"
              >
                <path d="M5 12l5 5 9-10" />
              </svg>
            </span>

            <h1 className="text-26 font-extrabold tracking-brand">{t("onboarding.done.title")}</h1>

            <p className="max-w-90 text-14 leading-copy text-muted-foreground">
              {t("onboarding.done.text", { name: createdName ?? "" })}
            </p>
          </div>
        ) : null}

        {step > 1 ? (
          <div className="flex gap-2.5">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={() => setStep((step - 1) as Step)}
            >
              {t("onboarding.back")}
            </Button>

            <Button
              type="button"
              size="lg"
              className="flex-2"
              onClick={() => (step === 2 ? setStep(3) : void finish())}
            >
              {step === 2 ? t("onboarding.next") : t("onboarding.finish")}
            </Button>
          </div>
        ) : null}
      </div>

      <AiConsentDialog />
    </main>
  );
}
